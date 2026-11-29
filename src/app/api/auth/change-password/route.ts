import { withUser, ok, body, RateLimitError } from "@/lib/api";
import { db } from "@/lib/db";
import { verifyPassword, hashPassword, passwordProblem, revokeAllSessions, createSession } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { ValidationError } from "@/lib/tasks";
import { tooManyAttempts, recordFailedAttempt } from "@/lib/rateLimit";

// Signed-in user changes their own password. Signs out every other device.
export const POST = withUser(async (req, user) => {
  const input = await body<{ currentPassword?: string; newPassword?: string }>(req);
  const current = String(input.currentPassword ?? "");
  const next = String(input.newPassword ?? "");
  const key = `change:${user.id}`;
  if (await tooManyAttempts([key])) throw new RateLimitError("Too many wrong attempts. Try again in 15 minutes.");

  const record = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  if (!(await verifyPassword(current, record.passwordHash))) {
    await recordFailedAttempt([key]);
    throw new ValidationError("Your current password is incorrect.");
  }
  const problem = passwordProblem(next);
  if (problem) throw new ValidationError(problem);
  if (current === next) throw new ValidationError("Choose a password different from your current one.");

  await db.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(next), passwordChangedAt: new Date() },
  });
  await revokeAllSessions(user.id);
  await createSession(user.id); // keep this device signed in
  await logActivity({ actorId: user.id, actorName: user.name, entityType: "user", entityId: user.id, action: "password_changed" });
  return ok();
});
