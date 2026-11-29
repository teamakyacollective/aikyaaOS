import { NextResponse } from "next/server";
import { isCrossOrigin } from "@/lib/api";
import { db } from "@/lib/db";
import { verifyPassword, createSession } from "@/lib/auth";
import { tooManyAttempts, recordFailedAttempt, clearAttempts } from "@/lib/rateLimit";
import { clientIp } from "@/lib/secure";

// Used to keep response time similar whether or not the email exists.
const DUMMY_HASH = "$2b$10$HN9CmSuIy8guRQK2CWn6kuy.L8wuehq/nwMncqlC4HaiJ4dVcl0Dq";

export async function POST(req: Request) {
  if (isCrossOrigin(req)) return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  let email = "", password = "";
  try {
    const data = await req.json();
    email = String(data.email ?? "").trim().toLowerCase();
    password = String(data.password ?? "");
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!email || !password) {
    return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
  }

  const keys = [`email:${email}`, `ip:${clientIp(req)}`];
  if (await tooManyAttempts(keys)) {
    return NextResponse.json(
      { error: "Too many failed sign-in attempts. Try again in 15 minutes." },
      { status: 429, headers: { "Retry-After": "900" } },
    );
  }

  const user = await db.user.findUnique({ where: { email } });
  const valid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || user.archivedAt || !valid) {
    await recordFailedAttempt(keys);
    return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  }
  await clearAttempts([`email:${email}`]);
  await createSession(user.id);
  return NextResponse.json({ ok: true });
}
