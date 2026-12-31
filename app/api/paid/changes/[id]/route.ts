import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { bad, hubFailed, requirePaid } from "@/lib/paid-api";
import { HubError, decideHubChange, connection } from "@/lib/paid-hub";
import { CHANGE_ID } from "@/lib/paid-rules";

/** Admin: approve or reject one waiting ad change. Approving applies it in the ad account at once. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = requirePaid(req, "admin");
  if ("error" in g) return g.error;
  const { id } = await params;
  const b = await req.json().catch(() => null) as { decision?: unknown; client?: unknown } | null;
  if (!CHANGE_ID.test(id)) return bad("Not found", 404);
  if (b?.decision !== "approve" && b?.decision !== "reject") return bad("Say approve or reject");
  // The client is always named: an answer must never land on another client's ads
  const hub = typeof b.client === "string" && b.client ? connection(b.client) : null;
  if (!hub) return bad("That client isn't connected any more", 404);
  // Logged before and after: if the answer gets lost, the log still shows who said yes
  audit(g.user.id, `paid.${b.decision}`, `${hub.client}: ${id}`);
  try {
    const r = await decideHubChange(hub, id, b.decision, g.user.name);
    audit(g.user.id, `paid.${r.status}`, `${hub.client}: ${id}${r.error ? `: ${r.error}` : ""}`);
    return NextResponse.json(r);
  } catch (e) {
    if (e instanceof HubError) return hubFailed(e);
    throw e;
  }
}
