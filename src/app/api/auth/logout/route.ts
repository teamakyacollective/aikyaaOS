import { NextResponse } from "next/server";
import { destroySession } from "@/lib/auth";
import { revokeFinanceAccess } from "@/lib/financeGate";

export async function POST() {
  await destroySession();
  await revokeFinanceAccess();
  return NextResponse.json({ ok: true });
}
