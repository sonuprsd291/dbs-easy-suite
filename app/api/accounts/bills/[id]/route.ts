import fs from "fs";
import path from "path";
import { UPLOAD_DIR } from "@/lib/db";
import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { bad, requireAccounts, tryPost } from "@/lib/accounts-api";
import { bills, cleanBill, lockError } from "@/lib/accounts-db";
import { canEditBill, canSeeBill } from "@/lib/accounts-bill-access";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireAccounts(req, "staff");
  if ("error" in auth) return auth.error;
  const b = bills.get((await params).id);
  if (!b || !canSeeBill(auth.role, auth.user.id, b)) return bad("Not found", 404);
  return NextResponse.json({ ...b, canEdit: canEditBill(auth.role, auth.user.id, b) });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireAccounts(req, "staff");
  if ("error" in auth) return auth.error;
  const cur = bills.get((await params).id);
  if (!cur || !canSeeBill(auth.role, auth.user.id, cur)) return bad("Not found", 404);
  if (!canEditBill(auth.role, auth.user.id, cur)) return bad("You can't change this", 403);
  // Once an accountant has matched it to the bank statement, staff can't change it
  if (auth.role === "staff" && bills.reconciled(cur.id)) return bad("This expense is already reconciled with the bank. Ask an accountant to change it.", 403);
  const v = cleanBill({ ...(await req.json().catch(() => ({}))), kind: cur.kind }, auth.role);
  if ("error" in v) return bad(v.error);
  // A new vendor or TDS section is rewritten onto the payments too
  const partyChanged = v.v.vendorId !== cur.vendorId || v.v.vendorName !== cur.vendorName || v.v.tdsSection !== cur.tdsSection;
  const l = lockError(cur.date, v.v.date, ...(partyChanged ? cur.payments.map((p) => p.date) : []));
  if (l) return bad(l);
  const r = tryPost(() => bills.update(cur.id, v.v));
  if (r instanceof NextResponse) return r;
  if (typeof r === "string") return bad(r);
  audit(auth.user.id, `accounts.${cur.kind}.update`, cur.number);
  return NextResponse.json(r);
}

/** ?mode=void keeps it on record with nothing in the books; otherwise it's deleted. */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireAccounts(req, "staff");
  if ("error" in auth) return auth.error;
  const cur = bills.get((await params).id);
  if (!cur || !canSeeBill(auth.role, auth.user.id, cur)) return bad("Not found", 404);
  if (!canEditBill(auth.role, auth.user.id, cur)) return bad("You can't change this", 403);
  if (auth.role === "staff" && bills.reconciled(cur.id)) return bad("This expense is already reconciled with the bank. Ask an accountant to remove it.", 403);
  const l = lockError(cur.date, ...cur.payments.map((p) => p.date));
  if (l) return bad(l);
  if (req.nextUrl.searchParams.get("mode") === "void") {
    const err = bills.void(cur.id);
    if (err) return bad(err);
    audit(auth.user.id, `accounts.${cur.kind}.void`, cur.number);
    return NextResponse.json(bills.get(cur.id));
  }
  if (cur.kind === "bill" && cur.payments.length) return bad("Remove its payments first");
  bills.remove(cur.id);
  try { fs.rmSync(path.join(UPLOAD_DIR, "accounts", cur.id.replace(/[^a-z0-9]/gi, "")), { recursive: true, force: true }); } catch { /* no files */ }
  audit(auth.user.id, `accounts.${cur.kind}.delete`, cur.number);
  return NextResponse.json({ ok: true });
}
