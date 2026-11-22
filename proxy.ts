import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

// Reachable without signing in
const PUBLIC_PAGES = ["/login", "/setup", "/form", "/crm-track.js", "/i"];
const PUBLIC_API = [
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/setup",
  "/api/public-config",
  "/api/system/licence/status", // signed revocation status, queried by client installs
  "/api/form", // website lead form (browser)
  "/api/leads/inbound", // server-to-server intake (checks its own API key)
  "/api/whatsapp/webhook", // Meta webhook
  "/api/meta/leads/webhook", // Meta Instant Form (lead ads) webhook, signed by Meta
  "/api/calendar", // private .ics feed (the secret link is the credential)
  "/api/brand", // logo image (shown on the login page and as the favicon)
  "/api/pub-invoice", // customer view of an invoice/quote (the secret link is the credential)
];
// Signed in, admin role only
const ADMIN_PAGES = ["/settings", "/users", "/crm/automations", "/crm/settings", "/crm/team-performance", "/invoicing/settings", "/invoicing/automations", "/projects/settings"];

const under = (path: string, list: string[]) => list.some((p) => path === p || path.startsWith(p + "/"));

/**
 * First line of defence: checks the signed session cookie and role.
 * Every API route also re-checks the user against the database (lib/auth.ts).
 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");

  if (under(pathname, isApi ? PUBLIC_API : PUBLIC_PAGES)) return NextResponse.next();

  const session = verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) {
    if (isApi) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const url = new URL("/login", req.url);
    if (pathname !== "/") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  if (!isApi && under(pathname, ADMIN_PAGES) && session.role !== "admin") {
    return NextResponse.redirect(new URL("/", req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.json|icon-.*\\.png|.*\\.svg$).*)"],
};
