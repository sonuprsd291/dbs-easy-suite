import { canSeeContact, canSeeLead } from "@/lib/access";
import { cleanBilling } from "@/lib/billing";
import { NextRequest, NextResponse } from "next/server";
import { connection } from "next/server";
import db, { getDb } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { cleanTags } from "@/lib/tags";

type Ctx = { params: Promise<{ id: string }> };
export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const c = db.contact.findById((await params).id);
  if (!c || !canSeeContact(auth.user, c)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const leads = db.contact.linkedLeads(c.id).filter((l) => canSeeLead(auth.user, l));
  const stages = new Map(db.stage.findMany().map((s) => [s.id, s]));
  const conv = leads.length
    ? (getDb().prepare(`SELECT id FROM Conversation WHERE leadId IN (${leads.map(() => "?").join(",")}) ORDER BY lastMsgAt DESC LIMIT 1`).get(...leads.map((l) => l.id)) as { id: string } | undefined)
    : undefined;
  return NextResponse.json({
    contact: { ...c, leadCount: leads.length },
    conversationId: conv?.id ?? null,
    leads: leads.map((l) => ({ id: l.id, name: l.name, value: l.value, source: l.source, createdAt: l.createdAt, stage: stages.get(l.stageId)?.name ?? l.stageId, stageColor: stages.get(l.stageId)?.color ?? "#999" })),
  });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const c = db.contact.findById((await params).id);
  if (!c || !canSeeContact(auth.user, c)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const str = (v: unknown, n: number) => (typeof v === "string" ? (v.trim().slice(0, n) || null) : undefined);
  const name = str(b.name, 200);
  if (name === null) return NextResponse.json({ error: "Name can't be empty" }, { status: 400 });
  const bill = cleanBilling(b);
  if ("error" in bill) return NextResponse.json({ error: bill.error }, { status: 400 });
  db.contact.update(c.id, {
    name: name ?? undefined, phone: str(b.phone, 40), email: str(b.email, 200), company: str(b.company, 200), notes: str(b.notes, 5000),
    labels: Array.isArray(b.labels) ? cleanTags(b.labels) : undefined,
  });
  db.contact.setBilling(c.id, bill.value);
  const leadCount = db.contact.linkedLeads(c.id).filter((lead) => canSeeLead(auth.user, lead)).length;
  return NextResponse.json({ ...db.contact.findById(c.id), leadCount });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (auth.user.role !== "admin") return NextResponse.json({ error: "Admins only" }, { status: 403 });
  db.contact.delete((await params).id);
  return NextResponse.json({ ok: true });
}
