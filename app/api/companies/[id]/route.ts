import { canSeeCompany, canSeeContact, seesAllLeads } from "@/lib/access";
import { cleanTags } from "@/lib/tags";
import { cleanBilling } from "@/lib/billing";
import { NextRequest, NextResponse } from "next/server";
import { connection } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { COMPANY_FIELDS, cleanCore } from "@/lib/contact-fields";
import { companyRelated, teamList, userOk } from "@/lib/contacts-related";

type Ctx = { params: Promise<{ id: string }> };
export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const co = db.company.findById((await params).id);
  if (!co) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const contacts = db.company.contacts(co.id).filter((c) => canSeeContact(auth.user, c));
  if (!seesAllLeads(auth.user) && contacts.length === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const rel = companyRelated(auth.user, co.id);
  return NextResponse.json({ company: co, contacts: rel.people, deals: rel.deals, invoices: rel.invoices, projects: rel.projects, team: teamList() });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const id = (await params).id;
  const co = db.company.findById(id);
  if (!co || !canSeeCompany(auth.user, id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const str = (v: unknown, n: number) => (typeof v === "string" ? (v.trim().slice(0, n) || null) : undefined);
  const name = str(b.name, 200);
  if (name === null) return NextResponse.json({ error: "Name can't be empty" }, { status: 400 });
  const bill = cleanBilling(b);
  if ("error" in bill) return NextResponse.json({ error: bill.error }, { status: 400 });
  const core = cleanCore(b, COMPANY_FIELDS, userOk);
  if ("error" in core) return NextResponse.json({ error: core.error }, { status: 400 });
  try {
    db.company.update(id, { name: name ?? undefined, website: str(b.website, 200), phone: str(b.phone, 40), email: str(b.email, 200), notes: str(b.notes, 5000), labels: Array.isArray(b.labels) ? cleanTags(b.labels) : undefined });
    db.company.setBilling(id, bill.value);
    db.company.setCore(id, core.value);
    return NextResponse.json(db.company.findById(id));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't save" }, { status: 409 });
  }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (auth.user.role !== "admin") return NextResponse.json({ error: "Admins only" }, { status: 403 });
  db.company.delete((await params).id);
  return NextResponse.json({ ok: true });
}
