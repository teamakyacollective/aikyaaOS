// Next.js instrumentation hook — runs once when the server boots.
//
// 1. Refuses to start in production with missing/placeholder secrets.
// 2. Starts the in-process escalation scheduler (60s sweep). Rules must fire
//    within 5 minutes of trigger time. On serverless hosts, or when running
//    several instances, set ESCALATION_SCHEDULER=off and call
//    POST /api/cron/escalations from an external cron instead (idempotent
//    either way).
// 3. Logs unhandled request errors in one structured line; forward them to
//    your error tracker by setting ERROR_WEBHOOK_URL (see src/lib/errors.ts).

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { assertProductionEnv } = await import("./lib/env");
  assertProductionEnv();

  if (process.env.ESCALATION_SCHEDULER === "off") return;
  const g = globalThis as unknown as { __escalationTimer?: ReturnType<typeof setInterval> };
  if (g.__escalationTimer) return;

  const { runEscalationSweep } = await import("./lib/escalation");
  const { runHousekeeping } = await import("./lib/housekeeping");
  let runs = 0;
  const sweep = async () => {
    try {
      const res = await runEscalationSweep();
      if (res.fired > 0) console.log(`[escalation-engine] fired ${res.fired} rule(s) across ${res.checked} open tasks`);
      if (runs++ % 60 === 0) await runHousekeeping(); // roughly hourly
    } catch (err) {
      console.error("[escalation-engine] sweep failed:", err);
    }
  };
  g.__escalationTimer = setInterval(sweep, 60_000);
  // First sweep shortly after boot (let the DB connection settle).
  setTimeout(sweep, 3_000);
}

export async function onRequestError(
  err: unknown,
  request: { path: string; method: string },
  context: { routerKind: string; routePath: string; routeType: string },
) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportError } = await import("./lib/errors");
  await reportError(err, { method: request.method, path: request.path, route: context.routePath, kind: context.routeType });
}
