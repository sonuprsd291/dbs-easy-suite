import { NextRequest, NextResponse } from "next/server";
import { cleanBilling } from "@/lib/billing";
import { canSeeContact, canSeeLead } from "@/lib/access";
import { connection } from "next/server";
import db, { DEFAULT_CONTACT_LABELS } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { cleanTags } from "@/lib/tags";
import { PERSON_FIELDS, cleanCore } from "@/lib/contact-fields";
import { teamList, userOk } from "@/lib/contacts-related";

/** ?label= &q= &limit= &offset= — contacts this user can see, plus label counts. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const p = req.nextUrl.searchParams;
  const r = db.contact.list(auth.user, {
    label: p.get("label") || undefined, q: p.get("q") || undefined,
    limit: Number(p.get("limit")) || 100, offset: Number(p.get("offset")) || 0,
  });
  return NextResponse.json({ ...r, defaultLabels: DEFAULT_CONTACT_LABELS, team: teamList() });
}

export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  const str = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
  const name = str(b.name, 200);
  if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });
  const bill = cleanBilling(b);
  if ("error" in bill) return NextResponse.json({ error: bill.error }, { status: 400 });
  const core = cleanCore(b, PERSON_FIELDS, userOk);
  if ("error" in core) return NextResponse.json({ error: core.error }, { status: 400 });
  const r = db.contact.create({
    name, phone: str(b.phone, 40), email: str(b.email, 200), company: str(b.company, 200), notes: str(b.notes, 5000),
    labels: cleanTags(b.labels), createdBy: auth.user.id,
  });
  if (r.existing && !canSeeContact(auth.user, r.contact)) return NextResponse.json({ error: "Contact already exists" }, { status: 409 });
  if (!r.existing) { db.contact.setBilling(r.contact.id, bill.value); db.contact.setCore(r.contact.id, { ...core.value, ownerId: core.value.ownerId || auth.user.id }); }
  const contact = db.contact.findById(r.contact.id);
  const leadCount = db.contact.linkedLeads(r.contact.id).filter((lead) => canSeeLead(auth.user, lead)).length;
  return NextResponse.json({ ...r, contact: { ...contact, leadCount } }, { status: r.existing ? 200 : 201 });
}
