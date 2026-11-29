import { describe, it, expect, beforeAll } from "vitest";
import { hasDb } from "../helpers";
import { db } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { tooManyAttempts, recordFailedAttempt, clearAttempts, MAX_FAILURES } from "@/lib/rateLimit";
import { createResetToken, resetPasswordWithToken } from "@/lib/passwordReset";

describe.skipIf(!hasDb)("rate limiting", () => {
  it("blocks a key after too many failures and clears on success", async () => {
    const key = `email:rl-${Date.now()}@example.com`;
    for (let i = 0; i < MAX_FAILURES - 1; i++) await recordFailedAttempt([key]);
    expect(await tooManyAttempts([key])).toBe(false);
    await recordFailedAttempt([key]);
    expect(await tooManyAttempts([key])).toBe(true);
    await clearAttempts([key]);
    expect(await tooManyAttempts([key])).toBe(false);
  });

  it("only counts attempts inside the window", async () => {
    const key = `email:window-${Date.now()}@example.com`;
    for (let i = 0; i < MAX_FAILURES; i++) await recordFailedAttempt([key]);
    const later = new Date(Date.now() + 16 * 60 * 1000);
    expect(await tooManyAttempts([key], later)).toBe(false);
  });
});

describe.skipIf(!hasDb)("password reset", () => {
  let userId: string;
  beforeAll(async () => {
    const user = await db.user.create({
      data: { name: "Reset Me", email: `reset-${Date.now()}@example.com`, passwordHash: await hashPassword("old-password-1") },
    });
    userId = user.id;
    await db.session.create({ data: { userId, token: `t-${Date.now()}`, expiresAt: new Date(Date.now() + 86400_000) } });
  });

  it("sets the new password, signs out everywhere, and works once", async () => {
    const raw = await createResetToken(userId);
    await resetPasswordWithToken(raw, "brand-new-password");
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(await verifyPassword("brand-new-password", user.passwordHash)).toBe(true);
    expect(await db.session.count({ where: { userId } })).toBe(0);
    await expect(resetPasswordWithToken(raw, "another-password-1")).rejects.toThrow(/invalid or has expired/);
  });

  it("invalidates older links when a new one is issued", async () => {
    const first = await createResetToken(userId);
    await createResetToken(userId);
    await expect(resetPasswordWithToken(first, "yet-another-pass")).rejects.toThrow();
  });

  it("rejects short passwords and expired links", async () => {
    const raw = await createResetToken(userId);
    await expect(resetPasswordWithToken(raw, "short")).rejects.toThrow(/at least 10/);
    await db.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { expiresAt: new Date(0) } });
    await expect(resetPasswordWithToken(raw, "long-enough-password")).rejects.toThrow(/expired/);
  });

  it("stores only a hash of the token", async () => {
    const raw = await createResetToken(userId);
    expect(await db.passwordResetToken.findFirst({ where: { tokenHash: raw } })).toBeNull();
  });
});

describe.skipIf(!hasDb)("activity log", () => {
  it("cannot be updated or deleted, even with raw SQL", async () => {
    const row = await db.activityLog.create({
      data: { actorName: "SYSTEM", entityType: "test", entityId: "1", action: "created" },
    });
    await expect(db.activityLog.update({ where: { id: row.id }, data: { action: "edited" } })).rejects.toThrow(/append-only/);
    await expect(db.$executeRawUnsafe(`DELETE FROM "ActivityLog" WHERE id = '${row.id}'`)).rejects.toThrow(/append-only/);
  });
});
