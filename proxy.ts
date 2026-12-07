import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

// Reachable without signing in
const PUBLIC_PAGES = ["/login", "/setup", "/form", "/crm-track.js", "/i", "/r", "/p", "/s", "/.well-known"];
const PUBLIC_API = [
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/setup",
  "/api/auth/google", // Sign in with Google (start, callback, authenticator step)
  "/api/public-config",
  "/api/system/licence/status", // signed revocation status, queried by client installs
  "/api/form", // website lead form (browser)
  "/api/leads/inbound", // server-to-server intake (checks its own API key)
  "/api/whatsapp/webhook", // Meta webhook
  "/api/meta/leads/webhook", // Meta Instant Form (lead ads) webhook, signed by Meta
  "/api/calendar", // private .ics feed (the secret link is the credential)
  "/api/brand", // logo image (shown on the login page and as the favicon)
  "/api/pub-invoice", // customer view of an invoice/quote (the secret link is the credential)
  "/api/mcp", // AI assistants (MCP): checks its own bearer token
  "/api/meta/relay", // Meta events forwarded by the DBS connect service (signed with this install's secret)
  "/api/oauth/token", // OAuth token endpoint (PKCE)
  "/api/oauth/register", // OAuth dynamic client registration
  "/api/marketing/leads", // Marketing Hub lead feed: checks its own bearer token
  "/api/pub-plant", // client portal of the Bottling Plant pack (the secret link is the credential; read-only)
  "/api/pub-staff", // a staff member's punch-in link from HR (the secret link is the credential)
];
// Signed in, admin role only
const ADMIN_PAGES = ["/settings", "/users", "/crm/automations", "/crm/settings", "/crm/team-performance", "/invoicing/settings", "/invoicing/automations", "/projects/settings"];

// Public demo (DEMO_MODE=1): refused so visitors can't lock others out, take data away or reach the outside world
const DEMO_BLOCKED_WRITES = [
  /^\/api\/(auth\/(password|2fa|google)|users|team|account|system|settings|brand|connect|connections|inbound-key|marketing\/key|oauth|push|notifications\/test|conversions\/test|social\/connect|accounts\/migrate|meta\/leads\/(sync|mapping))(\/|$)/,
  /^\/api\/whatsapp\/(send|broadcasts|templates|profile|sync)(\/|$)/,
  /^\/api\/leads\/[^/]+\/(email|whatsapp-template)$/,
  /^\/api\/(invoices|inventory\/purchases)\/[^/]+\/send$/,
];
const DEMO_BLOCKED_ALWAYS = [/^\/api\/(leads\/export|system\/backup|account\/tokens)(\/|$)/];
function demoBlocked(pathname: string, read: boolean): boolean {
  if (process.env.DEMO_MODE !== "1") return false;
  if (pathname === "/api/auth/login" || pathname === "/api/auth/logout") return false;
  return DEMO_BLOCKED_ALWAYS.some((r) => r.test(pathname)) || (!read && DEMO_BLOCKED_WRITES.some((r) => r.test(pathname)));
}

const under = (path: string, list: string[]) => list.some((p) => path === p || path.startsWith(p + "/"));
const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const EXTERNAL_WRITE_API = new Set(["/api/form", "/api/leads/inbound", "/api/leads/inbound/fields", "/api/mcp", "/api/oauth/token", "/api/oauth/register", "/api/meta/relay",
  "/api/whatsapp/webhook", "/api/meta/leads/webhook"]);

function originOf(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : null;
  } catch { return null; }
}

function allowBrowserWrite(req: NextRequest): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") return false;
  if (site === "same-origin") return true; // Browser-verified, including HTTPS terminated at a reverse proxy.
  const source = req.headers.get("origin") ?? req.headers.get("referer");
  if (!source) return true; // Command-line and server clients may omit both.
  const origin = originOf(source);
  return !!origin && (origin === req.nextUrl.origin || origin === originOf(process.env.APP_URL));
}

/**
 * First line of defence: checks the signed session cookie and role.
 * Every API route also re-checks the user against the database (lib/auth.ts).
 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");

  const read = READ_METHODS.has(req.method);
  if (isApi && !read && !EXTERNAL_WRITE_API.has(pathname) && !allowBrowserWrite(req)) {
    return NextResponse.json({ error: "Cross-origin requests cannot change this workspace" }, { status: 403 });
  }
  if (isApi && demoBlocked(pathname, read)) {
    return NextResponse.json({ error: "This is switched off in the live demo." }, { status: 403 });
  }
  if (under(pathname, isApi ? PUBLIC_API : PUBLIC_PAGES) && (read || !under(pathname, ["/api/brand"]))) {
    return NextResponse.next();
  }

  const session = verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) {
    if (isApi) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const url = new URL("/login", req.url);
    // The OAuth consent screen needs its query back after signing in
    if (pathname !== "/") url.searchParams.set("next", pathname.startsWith("/oauth/") ? pathname + req.nextUrl.search : pathname);
    return NextResponse.redirect(url);
  }

  if (!isApi && under(pathname, ADMIN_PAGES) && session.role !== "admin") {
    return NextResponse.redirect(new URL("/", req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sw.js|offline.html|manifest.json|icon-(?:192|512)\\.png$|(?:file|globe|next|vercel|window)\\.svg$).*)"],
};
