import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { clientParties } from "@/lib/packs/bottling/db";
import { portal } from "@/lib/packs/bottling/portal";
import { bad, requirePlant } from "@/lib/packs/bottling/access";

/** Client portal links: list (GET), make one for a client (POST { party }), turn one off (DELETE ?token). Owner, Plant Head, Sales. */
export async function GET(req: NextRequest) {
  await connection();
  const a = requirePlant(req, "order");
  if ("error" in a) return a.error;
  return NextResponse.json({ links: portal.list(), clients: clientParties() }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  const a = requirePlant(req, "order");
  if ("error" in a) return a.error;
  const b = (await req.json().catch(() => ({}))) as { party?: unknown };
  const party = typeof b.party === "string" ? clientParties().find((p) => p.toLowerCase() === (b.party as string).trim().toLowerCase()) : null;
  if (!party) return bad("Choose the client");
  const l = portal.create(party, a.user.id);
  audit(a.user.id, "bottling.portal.create", party);
  return NextResponse.json({ link: l }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const a = requirePlant(req, "order");
  if ("error" in a) return a.error;
  const t = req.nextUrl.searchParams.get("token") ?? "";
  const l = portal.list().find((x) => x.token === t);
  if (!l) return bad("Not found", 404);
  portal.revoke(t);
  audit(a.user.id, "bottling.portal.revoke", l.party);
  return NextResponse.json({ ok: true });
}
