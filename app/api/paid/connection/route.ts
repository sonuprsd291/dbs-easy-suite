import { NextRequest, NextResponse, connection as request } from "next/server";
import { audit } from "@/lib/audit";
import { bad, hubFailed, requirePaid } from "@/lib/paid-api";
import { HUB_KEY, HubError, cleanHubUrl, connections, readHubAds, removeConnection, saveConnection } from "@/lib/paid-hub";
import { lastDays } from "@/lib/paid-rules";

/** Admin: whose ads are connected. Keys are never sent back. */
const listed = () => ({ clients: connections().map(({ id, client, url, own }) => ({ id, client, url, own })) });

export async function GET(req: NextRequest) {
  await request();
  const g = requirePaid(req, "admin");
  if ("error" in g) return g.error;
  return NextResponse.json(listed());
}

/** Adds a client's ads, or replaces that client's key. The key itself says which client it is for. */
export async function PUT(req: NextRequest) {
  const g = requirePaid(req, "admin");
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => null) as { url?: unknown; key?: unknown; own?: unknown } | null;
  const url = cleanHubUrl(b?.url), key = typeof b?.key === "string" ? b.key.trim() : "";
  if (!url) return bad("Enter the Marketing Hub's address, starting with https://");
  if (!HUB_KEY.test(key)) return bad("That isn't an ads key. It starts with dbs_ads_");
  try {
    // Try it before saving, so a wrong key never replaces a working one
    const ads = await readHubAds({ url, key }, lastDays(7));
    saveConnection({ id: ads.clientId, client: ads.client, url, key, own: b?.own === true });
    audit(g.user.id, "paid.connect", `${ads.client} (${url})`);
    return NextResponse.json({ added: ads.client, ...listed() });
  } catch (e) {
    if (e instanceof HubError) return hubFailed(e);
    throw e;
  }
}

export async function DELETE(req: NextRequest) {
  const g = requirePaid(req, "admin");
  if ("error" in g) return g.error;
  const c = connections().find((x) => x.id === req.nextUrl.searchParams.get("client"));
  if (!c) return bad("That client isn't connected any more", 404);
  removeConnection(c.id);
  audit(g.user.id, "paid.disconnect", c.client);
  return NextResponse.json(listed());
}
