import { NextResponse } from "next/server";
import { runEscalationSweep } from "@/lib/escalation";
import { runHousekeeping } from "@/lib/housekeeping";
import { cronSecret } from "@/lib/env";
import { safeEqual } from "@/lib/secure";

// External-cron entry point for the escalation engine (serverless deployments).
// The in-process interval in src/instrumentation.ts covers long-lived servers;
// both paths are idempotent. Requires `Authorization: Bearer $CRON_SECRET`
// (mandatory in production; optional in development).
async function handle(req: Request) {
  const secret = cronSecret();
  if (secret) {
    const header = req.headers.get("authorization") ?? "";
    if (!safeEqual(header, `Bearer ${secret}`)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }
  const result = await runEscalationSweep();
  await runHousekeeping();
  return NextResponse.json(result);
}

export const POST = handle;
// Vercel Cron sends GET requests with the same Authorization header.
export const GET = handle;
