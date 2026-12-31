import { NextRequest, NextResponse, connection as request } from "next/server";
import { bad, crmLeads, requirePaid } from "@/lib/paid-api";
import { HubError, connection, connections, readHubAds } from "@/lib/paid-hub";
import { buildOverview, lastDays } from "@/lib/paid-rules";

/** GET ?days=7|30|90&client=<id>: one client's ad spend beside CRM leads and sales, and changes waiting for a yes. */
export async function GET(req: NextRequest) {
  await request();
  const g = requirePaid(req);
  if ("error" in g) return g.error;
  const admin = g.user.role === "admin", clients = connections().map((c) => ({ id: c.id, name: c.client }));
  if (!clients.length) return NextResponse.json({ connected: false, admin });
  const hub = connection(req.nextUrl.searchParams.get("client"));
  if (!hub) return bad("That client isn't connected any more", 404);
  const days = Number(req.nextUrl.searchParams.get("days"));
  try {
    const ads = await readHubAds(hub, lastDays([7, 30, 90].includes(days) ? days : 30));
    const leads = hub.own ? crmLeads(ads.range, ...ads.platforms.map((p) => p.campaignRange)) : null;
    return NextResponse.json({ connected: true, admin, canDecide: admin && ads.canApprove, clients, clientId: hub.id, ...buildOverview(ads, leads) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    // The client list comes along, so one client's broken key doesn't hide the others
    if (e instanceof HubError) return NextResponse.json({ error: e.message, clients, clientId: hub.id }, { status: e.status });
    throw e;
  }
}
