import { NextRequest, NextResponse, connection as request } from "next/server";
import { getDb } from "@/lib/db";
import { crmLeads, requirePaid } from "@/lib/paid-api";
import { HubError, connections, recentHubAds } from "@/lib/paid-hub";
import { around, dayInIndia, lastDays, leadCost, platformOf } from "@/lib/paid-rules";

/** Older leads would mean reading every lead since, for an average nobody acts on any more */
const DAYS = 90;

/** GET ?id=<lead>: the campaign that brought one lead and about what it cost. `cost` is null when no ad brought it. */
export async function GET(req: NextRequest) {
  await request();
  const g = requirePaid(req);
  if ("error" in g) return g.error;
  const nothing = NextResponse.json({ cost: null });
  const own = connections().find((c) => c.own), row = getDb().prepare("SELECT id, createdAt FROM Lead WHERE id = ?").get(req.nextUrl.searchParams.get("id") ?? "") as { id: string; createdAt: string } | undefined;
  if (!own || !row) return nothing;
  const day = dayInIndia(row.createdAt);
  if (day < lastDays(DAYS).start) return nothing;
  const range = around(day), leads = crmLeads(range), lead = leads.find((l) => l.id === row.id);
  if (!lead || !platformOf(lead)) return nothing;
  try {
    return NextResponse.json({ cost: leadCost(await recentHubAds(own, range), leads, lead) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof HubError) return nothing; // the lead page works without it; the Ads tab says what's wrong
    throw e;
  }
}
