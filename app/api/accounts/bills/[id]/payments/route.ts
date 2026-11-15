import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { bad, requireAccounts, tryPost } from "@/lib/accounts-api";
import { accounts, acToday, bills, isDate, lockError } from "@/lib/accounts-db";

type Ctx = { params: Promise<{ id: string }> };

/** Pay a bill: { date, accountId (bank/cash), amount (paise paid out), tds (paise held back), reference } */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const b = bills.get((await params).id);
  if (!b) return bad("Not found", 404);
  const body = await req.json().catch(() => ({}));
  const date = isDate(body.date) ? body.date : acToday();
  const acc = accounts.get(String(body.accountId ?? ""));
  if (!acc || !(["bank", "cash"].includes(acc.sub) || acc.type === "liability" || acc.type === "equity") || acc.sysKey === "ap") return bad("Choose what it was paid from");
  const amount = Math.round(Number(body.amount)), tds = Math.round(Number(body.tds) || 0);
  if (!Number.isFinite(amount) || amount < 0 || tds < 0 || amount + tds <= 0) return bad("Enter the amount paid");
  const l = lockError(date);
  if (l) return bad(l);
  const r = tryPost(() => bills.addPayment(b.id, { date, accountId: acc.id, amount, tds, reference: typeof body.reference === "string" ? body.reference.trim().slice(0, 100) || null : null }));
  if (r instanceof NextResponse) return r;
  if (typeof r === "string") return bad(r);
  audit(auth.user.id, "accounts.bill.pay", `${b.number} · ${amount / 100}`);
  return NextResponse.json(r, { status: 201 });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const b = bills.get((await params).id);
  if (!b) return bad("Not found", 404);
  const p = b.payments.find((x) => x.id === req.nextUrl.searchParams.get("paymentId"));
  if (!p) return bad("Payment not found", 404);
  const l = lockError(p.date);
  if (l) return bad(l);
  const r = bills.removePayment(b.id, p.id);
  if (typeof r === "string") return bad(r);
  audit(auth.user.id, "accounts.bill.unpay", b.number);
  return NextResponse.json(r);
}
