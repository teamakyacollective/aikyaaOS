import { createHash, timingSafeEqual } from "crypto";

/** Constant-time string comparison (avoids leaking secrets via timing). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Best-effort client IP from proxy headers (Railway, Render, Fly, Vercel all set x-forwarded-for). */
export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}
