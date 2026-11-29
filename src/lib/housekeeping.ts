import { db } from "./db";
import { pruneAttempts } from "./rateLimit";

// Periodic cleanup of short-lived rows. Safe to run often.
export async function runHousekeeping(now = new Date()) {
  await pruneAttempts(now);
  await db.session.deleteMany({ where: { expiresAt: { lt: now } } });
  await db.passwordResetToken.deleteMany({
    where: { expiresAt: { lt: new Date(now.getTime() - 7 * 24 * 3600 * 1000) } },
  });
}
