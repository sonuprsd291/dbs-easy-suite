import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { leadsMerged } from "@/lib/packs/hooks";

/** Admin: fold the lead in the URL into another lead ({ intoId }). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const { intoId } = await req.json().catch(() => ({}));
  if (!intoId || intoId === id) return NextResponse.json({ error: "Choose a different lead to merge into" }, { status: 400 });
  const a = db.lead.findById(id), b = db.lead.findById(String(intoId));
  if (!a || !b) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  db.lead.merge(b.id, a.id);
  leadsMerged(a.id, b.id);
  audit(auth.user.id, "lead.merge", `${a.name} → ${b.name}`);
  return NextResponse.json({ ok: true, id: b.id });
}
