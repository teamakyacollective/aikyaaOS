import { db } from "./db";

// Failed-attempt rate limiting backed by the database, so it works the same
// with one server or several. Keys look like "email:a@b.com" or "ip:1.2.3.4".

export const WINDOW_MS = 15 * 60 * 1000;
export const MAX_FAILURES = 5; // per key per window
export const MAX_IP_FAILURES = 30; // looser limit per IP (shared offices/NAT)

function limitFor(key: string) {
  return key.startsWith("ip:") ? MAX_IP_FAILURES : MAX_FAILURES;
}

export async function tooManyAttempts(keys: string[], now = new Date()): Promise<boolean> {
  const since = new Date(now.getTime() - WINDOW_MS);
  for (const key of keys) {
    const count = await db.loginAttempt.count({ where: { key, createdAt: { gte: since } } });
    if (count >= limitFor(key)) return true;
  }
  return false;
}

export async function recordFailedAttempt(keys: string[]) {
  await db.loginAttempt.createMany({ data: keys.map((key) => ({ key })) });
}

export async function clearAttempts(keys: string[]) {
  await db.loginAttempt.deleteMany({ where: { key: { in: keys } } });
}

/** Housekeeping: drop rows older than a day. Called from the escalation sweep. */
export async function pruneAttempts(now = new Date()) {
  await db.loginAttempt.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 24 * 3600 * 1000) } } });
}
