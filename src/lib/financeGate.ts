import { cookies } from "next/headers";
import { createHmac } from "crypto";
import { BRAND } from "./brand";
import { sessionSecret, financePassword } from "./env";
import { safeEqual } from "./secure";

// Shared password gate on the finance (Money) section, on top of role checks.
// Password comes from FINANCE_PASSWORD. The unlock cookie is bound to the
// user who unlocked it, so it can't be reused by another account.

const COOKIE = `${BRAND.slug}_finance`;

function sign(userId: string) {
  return createHmac("sha256", sessionSecret()).update(`finance:${userId}`).digest("hex").slice(0, 32);
}

export function checkFinancePassword(input: string): boolean {
  return safeEqual(input, financePassword());
}

export async function hasFinanceAccess(userId: string): Promise<boolean> {
  const jar = await cookies();
  const raw = jar.get(COOKIE)?.value;
  return !!raw && safeEqual(raw, sign(userId));
}

export async function grantFinanceAccess(userId: string) {
  const jar = await cookies();
  jar.set(COOKIE, sign(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 8 * 3600, // re-ask every 8 hours
    path: "/",
  });
}

export async function revokeFinanceAccess() {
  const jar = await cookies();
  jar.delete(COOKIE);
}
