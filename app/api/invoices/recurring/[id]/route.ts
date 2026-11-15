import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { recurring, upcoming } from "@/lib/invoice-recurring";
import { cleanRecurring, requireRecurringUser } from "@/lib/invoice-recurring-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireRecurringUser(req);
  if ("error" in auth) return auth.error;
  const r = recurring.get((await params).id);
  if (!r) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ...r, upcoming: r.active ? upcoming(r, 6) : [], invoices: recurring.invoices(r.id) });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireRecurringUser(req);
  if ("error" in auth) return auth.error;
  const id = (await params).id;
  if (!recurring.get(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const v = cleanRecurring(await req.json().catch(() => ({})), auth.user.id, true);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  const r = recurring.update(id, v.value)!;
  audit(auth.user.id, "recurring.update", r.name);
  return NextResponse.json({ ...r, upcoming: r.active ? upcoming(r, 6) : [], invoices: recurring.invoices(r.id) });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireRecurringUser(req);
  if ("error" in auth) return auth.error;
  const r = recurring.get((await params).id);
  if (!r) return NextResponse.json({ error: "Not found" }, { status: 404 });
  recurring.remove(r.id);
  audit(auth.user.id, "recurring.delete", r.name);
  return NextResponse.json({ ok: true });
}
