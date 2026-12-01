import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { bad, requireAccounts } from "@/lib/accounts-api";
import { acDb, bills, vendors } from "@/lib/accounts-db";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireAccounts(req, "read");
  if ("error" in auth) return auth.error;
  const v = vendors.get((await params).id);
  if (!v) return bad("Not found", 404);
  const list = bills.list({ vendorId: v.id });
  // Totals over every bill, not just the ones listed
  const t = acDb().prepare(`SELECT COALESCE(SUM(MAX(total - paid, 0)),0) payable, COALESCE(SUM(total),0) spent, COUNT(*) n FROM AcBill WHERE vendorId = ? AND status != 'void'`).get(v.id) as { payable: number; spent: number; n: number };
  return NextResponse.json({ vendor: v, bills: list, payable: t.payable, spent: t.spent, more: list.length < (acDb().prepare("SELECT COUNT(*) n FROM AcBill WHERE vendorId = ?").get(v.id) as { n: number }).n });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const cur = vendors.get((await params).id);
  if (!cur) return bad("Not found", 404);
  const b = await req.json().catch(() => ({}));
  if (typeof b.archived === "boolean" && Object.keys(b).length === 1) { vendors.setArchived(cur.id, b.archived); return NextResponse.json(vendors.get(cur.id)); }
  const v = vendors.clean(b, cur);
  if ("error" in v) return bad(v.error);
  const same = vendors.findByName(v.v.name);
  if (same && same.id !== cur.id) return bad(`A vendor called “${v.v.name}” already exists`);
  audit(auth.user.id, "accounts.vendor.update", cur.name);
  return NextResponse.json(vendors.update(cur.id, v.v));
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const cur = vendors.get((await params).id);
  if (!cur) return bad("Not found", 404);
  const err = vendors.remove(cur.id);
  if (err) return bad(err);
  audit(auth.user.id, "accounts.vendor.delete", cur.name);
  return NextResponse.json({ ok: true });
}
