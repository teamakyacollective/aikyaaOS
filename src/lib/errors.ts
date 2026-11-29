// Error reporting. Always logs one JSON line (easy to search in any host's
// log viewer). If ERROR_WEBHOOK_URL is set, also POSTs the error there — point
// it at Slack/Discord incoming webhooks, or an error tracker's ingest URL.
// For full Sentry integration, see "Error monitoring" in DEPLOYMENT.md.

export async function reportError(err: unknown, context: Record<string, unknown> = {}) {
  const e = err instanceof Error ? err : new Error(String(err));
  const entry = {
    level: "error",
    time: new Date().toISOString(),
    message: e.message,
    stack: e.stack?.split("\n").slice(0, 8).join("\n"),
    digest: (e as { digest?: string }).digest,
    ...context,
  };
  console.error(JSON.stringify(entry));

  const url = process.env.ERROR_WEBHOOK_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: `[${process.env.NEXT_PUBLIC_APP_SLUG ?? "nucleus"}] ${e.message} (${context.method ?? ""} ${context.path ?? ""})`, ...entry }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // never let reporting failures cascade
  }
}
