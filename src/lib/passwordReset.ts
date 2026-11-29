import { randomBytes } from "crypto";
import { db } from "./db";
import { hashPassword, passwordProblem, revokeAllSessions } from "./auth";
import { sha256 } from "./secure";
import { sendEmail } from "./email";
import { BRAND } from "./brand";
import { logActivity } from "./activity";
import { ValidationError } from "./tasks";

export const RESET_TTL_MS = 60 * 60 * 1000; // links work for 1 hour

/** Creates a one-time reset token and returns the raw value (only its hash is stored). */
export async function createResetToken(userId: string): Promise<string> {
  const raw = randomBytes(32).toString("hex");
  // Any older unused links for this user stop working.
  await db.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
  await db.passwordResetToken.create({
    data: { userId, tokenHash: sha256(raw), expiresAt: new Date(Date.now() + RESET_TTL_MS) },
  });
  return raw;
}

export function resetLink(baseUrl: string, raw: string) {
  return `${baseUrl}/reset-password?token=${raw}`;
}

export async function sendResetEmail(to: string, name: string, link: string) {
  await sendEmail({
    to,
    subject: `Reset your ${BRAND.productName} password`,
    text: [
      `Hi ${name},`,
      `Someone (hopefully you) asked to reset your ${BRAND.productName} password. Open this link within 1 hour to choose a new one:`,
      link,
      "If you didn't ask for this, you can ignore this email. Your password won't change.",
    ].join("\n\n"),
  });
}

/** Validates the token, sets the new password, and signs the user out everywhere. */
export async function resetPasswordWithToken(raw: string, newPassword: string) {
  const problem = passwordProblem(newPassword);
  if (problem) throw new ValidationError(problem);
  const token = await db.passwordResetToken.findUnique({ where: { tokenHash: sha256(raw) }, include: { user: true } });
  if (!token || token.usedAt || token.expiresAt < new Date() || token.user.archivedAt) {
    throw new ValidationError("This reset link is invalid or has expired. Request a new one.");
  }
  // Mark used first (atomic guard against double use).
  const claimed = await db.passwordResetToken.updateMany({
    where: { id: token.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  if (claimed.count === 0) throw new ValidationError("This reset link has already been used.");

  await db.user.update({
    where: { id: token.userId },
    data: { passwordHash: await hashPassword(newPassword), passwordChangedAt: new Date() },
  });
  await revokeAllSessions(token.userId);
  await logActivity({
    actorId: token.userId, actorName: token.user.name,
    entityType: "user", entityId: token.userId,
    action: "password_reset",
  });
  return token.userId;
}
