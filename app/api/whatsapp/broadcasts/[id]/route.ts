import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { seesAllLeads } from "@/lib/access";
import { getDb } from "@/lib/db";
import { cancelBroadcast, counts, recipientsOf, type BroadcastRow } from "@/lib/broadcast";

function load(req: NextRequest, id: string) {
  const auth = requireUser(req);
  if ("error" in auth) return auth;
  if (!seesAllLeads(auth.user)) return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) };
  const b = getDb().prepare("SELECT * FROM Broadcast WHERE id = ?").get(id) as BroadcastRow | undefined;
  if (!b) return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) };
  return { ...auth, b };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = load(req, (await params).id);
  if ("error" in r) return r.error;
  return NextResponse.json({ ...r.b, counts: counts(r.b.id), recipients: recipientsOf(r.b.id) });
}

/** Stop a broadcast that is still sending (people already sent to keep their message). */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = load(req, (await params).id);
  if ("error" in r) return r.error;
  cancelBroadcast(r.b.id);
  return NextResponse.json({ ok: true });
}
