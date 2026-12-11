import { isBranchManager } from "@/lib/access";
import { businessToday } from "@/lib/business-date";
import { NextRequest, NextResponse } from "next/server";
import { requireInvoiceUser, canSeeInvoice, logOnLead, money } from "@/lib/invoice-api";
import { audit } from "@/lib/audit";
import { accounts } from "@/lib/accounts-db";
import { addPayment, getInvoice, issueBlock, removePayment } from "@/lib/invoice-db";

type Ctx = { params: Promise<{ id: string }> };

/** { amount (paise), paidOn?: yyyy-mm-dd, method?, reference?, note? } */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const inv = getInvoice(id);
  if (!inv || !canSeeInvoice(auth.user, inv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (inv.type !== "invoice" && inv.type !== "receipt") return NextResponse.json({ error: "Payments can only be recorded on invoices and advance receipts" }, { status: 400 });
  if (inv.status === "cancelled") return NextResponse.json({ error: `This ${inv.type === "receipt" ? "receipt" : "invoice"} is cancelled` }, { status: 400 });
  if (inv.status === "draft") { const b = issueBlock(inv); if (b) return NextResponse.json({ error: `Recording a payment issues the invoice, but: ${b}` }, { status: 400 }); }
  const body = await req.json().catch(() => ({}));
  const amount = Math.round(Number(body.amount));
  if (!Number.isFinite(amount) || amount <= 0) return NextResponse.json({ error: "Enter the amount received" }, { status: 400 });
  const tds = body.tds === undefined || body.tds === "" ? 0 : Math.round(Number(body.tds));
  if (!Number.isFinite(tds) || tds < 0) return NextResponse.json({ error: "TDS must be an amount" }, { status: 400 });
  if (amount + tds > inv.total - inv.paid) return NextResponse.json({ error: inv.type === "receipt" ? "That is more than the receipt's amount. Change the receipt's amount first." : "That is more than the balance due" }, { status: 400 });
  // Which bank/cash account it went into (Accounts app); must be one
  let accountId: string | null = null;
  if (typeof body.accountId === "string" && body.accountId) {
    const a = accounts.get(body.accountId);
    if (!a || !["bank", "cash"].includes(a.sub)) return NextResponse.json({ error: "Pick a bank or cash account" }, { status: 400 });
    accountId = a.id;
  }
  const paidOn = typeof body.paidOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.paidOn) ? body.paidOn : businessToday();
  const updated = addPayment(id, { amount, paidOn, method: body.method, reference: body.reference, note: body.note, tds, accountId });
  audit(auth.user.id, "invoice.payment", `${inv.number} · ${amount / 100}`);
  logOnLead(inv, auth.user.id, `payment of ${money(amount)} recorded${body.method ? ` (${String(body.method).slice(0, 40)})` : ""}`);
  return NextResponse.json(updated, { status: 201 });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  if (isBranchManager(auth.user)) return NextResponse.json({ error: "Only an admin can delete this" }, { status: 403 });
  const { id } = await params;
  const inv = getInvoice(id);
  if (!inv || !canSeeInvoice(auth.user, inv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const paymentId = req.nextUrl.searchParams.get("paymentId") ?? "";
  if (!inv.payments.some((p) => p.id === paymentId)) return NextResponse.json({ error: "Payment not found" }, { status: 404 });
  if (inv.adjustments?.length) return NextResponse.json({ error: "This advance is adjusted against an invoice. Remove it from that invoice's payments first." }, { status: 400 });
  audit(auth.user.id, "invoice.payment.remove", inv.number);
  logOnLead(inv, auth.user.id, `payment of ${money(inv.payments.find((p) => p.id === paymentId)?.amount ?? 0)} removed`);
  return NextResponse.json(removePayment(id, paymentId));
}
