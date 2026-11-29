import { NextResponse } from "next/server";
import { isCrossOrigin } from "@/lib/api";
import { resetPasswordWithToken } from "@/lib/passwordReset";
import { ValidationError } from "@/lib/tasks";

export async function POST(req: Request) {
  if (isCrossOrigin(req)) return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  const data = await req.json().catch(() => ({}));
  const token = String(data.token ?? "");
  const password = String(data.password ?? "");
  if (!token) return NextResponse.json({ error: "Missing reset token." }, { status: 400 });
  try {
    await resetPasswordWithToken(token, password);
  } catch (err) {
    if (err instanceof ValidationError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
  return NextResponse.json({ ok: true });
}
