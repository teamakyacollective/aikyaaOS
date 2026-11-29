import { NextResponse, type NextRequest } from "next/server";
import { BRAND } from "@/lib/brand";

// Cheap redirect layer for pages: no cookie -> /login. Real session
// validation happens server-side in the (app) layout and in every API handler.
// API routes are excluded from the matcher (they answer 401 themselves), which
// also keeps large uploads from being buffered here.
const PUBLIC_PAGES = ["/login", "/forgot-password", "/reset-password"];

export function proxy(req: NextRequest) {
  const hasSession = req.cookies.has(`${BRAND.slug}_session`);
  const { pathname } = req.nextUrl;
  const isPublic = PUBLIC_PAGES.includes(pathname);

  if (!hasSession && !isPublic) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  // Signed-in users visiting /login are redirected by the page itself, after
  // the session is actually validated (a stale cookie must not loop).
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
