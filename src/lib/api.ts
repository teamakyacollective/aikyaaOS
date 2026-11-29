import { NextResponse } from "next/server";
import { getSessionUser, type SessionUser } from "./auth";
import { ValidationError, ForbiddenError } from "./tasks";
import { hasFinanceAccess } from "./financeGate";
import { reportError } from "./errors";

// Small wrapper for API route handlers: auth + uniform error responses.

type Handler = (req: Request, user: SessionUser, params: Record<string, string>) => Promise<Response>;

/**
 * CSRF defence in depth (session cookies are already SameSite=Lax): reject
 * state-changing requests whose Origin header points at another site.
 */
export function isCrossOrigin(req: Request): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return false;
  const origin = req.headers.get("origin");
  if (!origin) return false; // same-origin fetches from older browsers, server-to-server
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

export function withUser(fn: Handler) {
  return async (req: Request, ctx: { params: Promise<Record<string, string>> }) => {
    if (isCrossOrigin(req)) return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    try {
      const params = ctx?.params ? await ctx.params : {};
      return await fn(req, user, params);
    } catch (err) {
      if (err instanceof ValidationError) return NextResponse.json({ error: err.message }, { status: 400 });
      if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
      if (err instanceof RateLimitError) return NextResponse.json({ error: err.message }, { status: 429 });
      await reportError(err, { method: req.method, path: new URL(req.url).pathname });
      return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
    }
  };
}

export function ok(data: unknown = { ok: true }) {
  return NextResponse.json(data);
}

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new ValidationError("Invalid JSON body.");
  }
}

export function requireCeo(user: SessionUser) {
  if (!user.isCeo) throw new ForbiddenError("Only CEO/Ops can do this.");
}

/** Money endpoints require the role *and* the finance password unlock. */
export async function requireFinanceUnlocked(user: SessionUser) {
  if (!user.isCeo && !user.isFinance) throw new ForbiddenError("Only Finance or CEO/Ops can do this.");
  if (!(await hasFinanceAccess(user.id))) throw new ForbiddenError("Unlock the Money section first.");
}

/** Error for too many attempts; mapped to HTTP 429 by withUser. */
export class RateLimitError extends Error {}
