import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { bad, requireAccounts } from "@/lib/accounts-api";
import { bills, vendors } from "@/lib/accounts-db";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireAccounts(req, "read");
  if ("error" in auth) return auth.error;
  const v = vendors.get((await params).id);
  if (!v) return bad("Not found", 404);
  const list = bills.list({ vendorId: v.id });
  const live = list.filter((b) => b.status !== "void");
  return NextResponse.json({ vendor: v, bills: list, payable: live.reduce((s, b) => s + b.due, 0), spent: live.reduce((s, b) => s + b.total, 0) });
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
