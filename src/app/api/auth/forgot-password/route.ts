import { NextResponse } from "next/server";
import { isCrossOrigin } from "@/lib/api";
import { db } from "@/lib/db";
import { createResetToken, resetLink, sendResetEmail } from "@/lib/passwordReset";
import { tooManyAttempts, recordFailedAttempt } from "@/lib/rateLimit";
import { appUrl } from "@/lib/env";
import { clientIp } from "@/lib/secure";

// Always answers the same way, so it can't be used to discover which emails
// have accounts. Limited to a few requests per email/IP per 15 minutes.
export async function POST(req: Request) {
  if (isCrossOrigin(req)) return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  const data = await req.json().catch(() => ({}));
  const email = String(data.email ?? "").trim().toLowerCase();
  const generic = NextResponse.json({ ok: true, message: "If that email has an account, a reset link is on its way." });
  if (!email) return NextResponse.json({ error: "Enter your email." }, { status: 400 });

  const keys = [`reset:${email}`, `ip:${clientIp(req)}`];
  if (await tooManyAttempts(keys)) {
    return NextResponse.json({ error: "Too many requests. Try again in 15 minutes." }, { status: 429 });
  }
  await recordFailedAttempt(keys); // counts every request, not just failures

  const user = await db.user.findUnique({ where: { email } });
  if (!user || user.archivedAt) return generic;
  const raw = await createResetToken(user.id);
  try {
    await sendResetEmail(user.email, user.name, resetLink(appUrl(req), raw));
  } catch (err) {
    console.error("[forgot-password] email failed:", err);
  }
  return generic;
}
