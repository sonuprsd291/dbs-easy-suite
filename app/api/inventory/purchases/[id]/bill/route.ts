import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { getDb } from "@/lib/db";
import { bills, cleanBill, lockError } from "@/lib/accounts-db";
import { purchases, stockAccountId } from "@/lib/inventory-purchase";
import { bad, canBill, isDate, requireInventory, todayIso } from "@/lib/inventory-api";

type Ctx = { params: Promise<{ id: string }> };

/** Turn the received, not yet billed goods into a supplier bill in Accounts: { billNo, date, dueDate } */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  if (!canBill(auth.user)) return bad("Only an accountant in Accounts can make bills", 403);
  const id = (await params).id;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  // Nothing below waits, and it runs in one transaction: two clicks can't both bill the same goods
  return getDb().transaction(() => {
    const po = purchases.get(id);
    if (!po) return bad("Purchase order not found", 404);
    const lines = po.lines.map((l) => ({ l, q: Math.round((l.received - l.billed) * 1000) / 1000 })).filter((x) => x.q > 0);
    if (!lines.length) return bad("Nothing received is waiting to be billed");
    const acc = stockAccountId();
    if (!acc) return bad("Add a Stock-type account (for example “Inventory Asset”) in Accounts → Chart of accounts first");
    const date = isDate(b.date) ? b.date : todayIso();
    const v = cleanBill({
      kind: "bill", vendorId: po.vendorId, billNo: typeof b.billNo === "string" ? b.billNo : null, date, dueDate: isDate(b.dueDate) ? b.dueDate : null,
      notes: `From ${po.ref}`, items: lines.map(({ l, q }) => ({ description: `${l.name} × ${q}${l.unit ? " " + l.unit : ""}`, accountId: acc, amount: Math.round(q * l.rate), gstRate: Math.min(28, l.gstRate) })),
    });
    if ("error" in v) return bad(v.error);
    const lock = lockError(v.v.date);
    if (lock) return bad(lock);
    const bill = bills.create(v.v, auth.user.id);
    purchases.markBilled(po.id, bill.id);
    audit(auth.user.id, "inventory.po.bill", `${po.ref} → ${bill.number}`);
    return NextResponse.json({ ok: true, billId: bill.id, number: bill.number }, { status: 201 });
  })();
}
