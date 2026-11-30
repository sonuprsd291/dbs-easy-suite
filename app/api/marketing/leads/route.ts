import { NextRequest, NextResponse } from "next/server";
import { userForToken } from "@/lib/api-tokens";
import { userHasApp } from "@/lib/apps";
import { featureOn } from "@/lib/features";
import { enabledModules } from "@/lib/licence";
import { getDb, toPublicUser } from "@/lib/db";
import { leadFeed, marketingKeyMatches } from "@/lib/marketing-feed";
import { clientIp, isRateLimited, recordFailure } from "@/lib/auth";

/**
 * GET /api/marketing/leads?since=YYYY-MM-DD&after=<cursor>
 * Lead feed for the DBS Marketing Hub (see lib/marketing-feed.ts): sources, campaigns, stages and invoiced
 * amounts — never names, phone numbers, emails or messages.
 * Auth: the Marketing Hub key (CRM → Settings → Website & tracking → Marketing Hub), or an admin's personal token.
 */
const hits = new Map<string, { n: number; t: number }>();
function limited(key: string): boolean {
  const now = Date.now(), h = hits.get(key);
  if (!h || now - h.t > 60_000) { if (hits.size > 1000) hits.clear(); hits.set(key, { n: 1, t: now }); return false; }
  return ++h.n > 60;
}

export async function GET(req: NextRequest) {
  const ip = `mfeed|${clientIp(req)}`;
  if (isRateLimited(ip, 10)) return NextResponse.json({ error: "Too many failed attempts. Try again later." }, { status: 429 });
  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  let who: string;
  if (bearer?.startsWith("dbs_mh_")) {
    if (!marketingKeyMatches(bearer)) { recordFailure(ip); return NextResponse.json({ error: "The Marketing Hub key is invalid or was replaced" }, { status: 401 }); }
    who = "marketing-key";
  } else {
    const t = userForToken(bearer);
    if (!t || !featureOn("aiAccess")) { recordFailure(ip); return NextResponse.json({ error: "Use the Marketing Hub key from CRM → Settings → Website & tracking" }, { status: 401 }); }
    if (t.user.role !== "admin" || !userHasApp(toPublicUser(t.user), "crm")) return NextResponse.json({ error: "Use a token made by an admin: the Marketing Hub reads every lead" }, { status: 403 });
    who = t.tokenId;
  }
  if (!enabledModules().includes("crm")) return NextResponse.json({ error: "The CRM app is not switched on" }, { status: 403 });
  if (limited(who)) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "30" } });

  const since = req.nextUrl.searchParams.get("since");
  const after = req.nextUrl.searchParams.get("after");
  if (since && !/^\d{4}-\d{2}-\d{2}/.test(since)) return NextResponse.json({ error: "since must be YYYY-MM-DD" }, { status: 400 });
  if (after && (after.length > 120 || !after.includes("|"))) return NextResponse.json({ error: "Bad cursor" }, { status: 400 });

  const stages = getDb().prepare("SELECT name, type, position FROM Stage ORDER BY position").all();
  const page = leadFeed(since, after);
  return NextResponse.json({ currency: "INR", stages, ...page }, { headers: { "Cache-Control": "no-store" } });
}
