import { NextRequest, NextResponse } from "next/server";
import { cleanTags } from "@/lib/tags";
import { cleanBilling } from "@/lib/billing";
import { canSeeCompany } from "@/lib/access";
import { connection } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { COMPANY_FIELDS, cleanCore } from "@/lib/contact-fields";
import { teamList, userOk } from "@/lib/contacts-related";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const label = (req.nextUrl.searchParams.get("label") ?? "").toLowerCase();
  const rows = db.company.list(auth.user, req.nextUrl.searchParams.get("q") ?? "");
  const out = label ? rows.filter((r) => { try { return (JSON.parse(r.labels ?? "[]") as string[]).some((l) => l.toLowerCase() === label); } catch { return false; } }) : rows;
  // The Companies page also wants the team (owner names); pickers just want the list
  return NextResponse.json(req.nextUrl.searchParams.get("withTeam") ? { companies: out, team: teamList() } : out);
}

export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  const str = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
  const name = str(b.name, 200);
  if (!name) return NextResponse.json({ error: "Company name is required" }, { status: 400 });
  const bill = cleanBilling(b);
  if ("error" in bill) return NextResponse.json({ error: bill.error }, { status: 400 });
  const core = cleanCore(b, COMPANY_FIELDS, userOk);
  if ("error" in core) return NextResponse.json({ error: core.error }, { status: 400 });
  const r = db.company.create({ name, website: str(b.website, 200), phone: str(b.phone, 40), email: str(b.email, 200), notes: str(b.notes, 5000), labels: cleanTags(b.labels) });
  if (r.existing && !canSeeCompany(auth.user, r.company.id)) return NextResponse.json({ error: "Company already exists" }, { status: 409 });
  if (!r.existing) { db.company.setBilling(r.company.id, bill.value); db.company.setCore(r.company.id, { ...core.value, ownerId: core.value.ownerId || auth.user.id }); }
  return NextResponse.json({ ...r, company: db.company.findById(r.company.id) }, { status: r.existing ? 200 : 201 });
}
