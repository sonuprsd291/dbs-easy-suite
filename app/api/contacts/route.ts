import { NextRequest, NextResponse } from "next/server";
import { connection } from "next/server";
import db, { DEFAULT_CONTACT_LABELS } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { cleanTags } from "@/lib/tags";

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
  return NextResponse.json({ ...r, defaultLabels: DEFAULT_CONTACT_LABELS });
}

export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  const str = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
  const name = str(b.name, 200);
  if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });
  const r = db.contact.create({
    name, phone: str(b.phone, 40), email: str(b.email, 200), company: str(b.company, 200), notes: str(b.notes, 5000),
    labels: cleanTags(b.labels), createdBy: auth.user.id,
  });
  if (!r.existing) {
    const g = str(b.gstin, 15)?.toUpperCase() ?? null;
    if (g || str(b.billingAddress, 500)) db.contact.setBilling(r.contact.id, { gstin: g && /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g) ? g : undefined, billingAddress: str(b.billingAddress, 500) ?? undefined });
  }
  return NextResponse.json(r, { status: r.existing ? 200 : 201 });
}
