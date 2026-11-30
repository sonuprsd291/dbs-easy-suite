import { NextRequest, NextResponse } from "next/server";
import { userForToken } from "@/lib/api-tokens";
import { userHasApp } from "@/lib/apps";
import { featureOn } from "@/lib/features";
import { enabledModules } from "@/lib/licence";
import { getDb, toPublicUser } from "@/lib/db";
import { leadFeed } from "@/lib/marketing-feed";

/**
 * GET /api/marketing/leads?since=YYYY-MM-DD&after=<cursor>
 * Lead feed for the DBS Marketing Hub (see lib/marketing-feed.ts): sources, campaigns, stages and invoiced
 * amounts — never names, phone numbers, emails or messages. Needs an admin's personal token
 * (My account → AI assistants; read access is enough).
 */
const hits = new Map<string, { n: number; t: number }>();
function limited(key: string): boolean {
  const now = Date.now(), h = hits.get(key);
  if (!h || now - h.t > 60_000) { if (hits.size > 1000) hits.clear(); hits.set(key, { n: 1, t: now }); return false; }
  return ++h.n > 60;
}

export async function GET(req: NextRequest) {
  if (!featureOn("aiAccess")) return NextResponse.json({ error: "Access for apps is switched off (Core settings → Features → AI assistants)" }, { status: 404 });
  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  const who = userForToken(bearer);
  if (!who) return NextResponse.json({ error: "The token is missing, invalid or expired" }, { status: 401 });
  if (who.user.role !== "admin") return NextResponse.json({ error: "Use a token made by an admin: the Marketing Hub reads every lead" }, { status: 403 });
  if (!enabledModules().includes("crm") || !userHasApp(toPublicUser(who.user), "crm")) return NextResponse.json({ error: "The CRM app is not switched on" }, { status: 403 });
  if (limited(who.tokenId)) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "30" } });

  const since = req.nextUrl.searchParams.get("since");
  const after = req.nextUrl.searchParams.get("after");
  if (since && !/^\d{4}-\d{2}-\d{2}/.test(since)) return NextResponse.json({ error: "since must be YYYY-MM-DD" }, { status: 400 });
  if (after && (after.length > 120 || !after.includes("|"))) return NextResponse.json({ error: "Bad cursor" }, { status: 400 });

  const stages = getDb().prepare("SELECT name, type, position FROM Stage ORDER BY position").all();
  const page = leadFeed(since, after);
  return NextResponse.json({ currency: "INR", stages, ...page }, { headers: { "Cache-Control": "no-store" } });
}
