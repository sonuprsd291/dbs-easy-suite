import { NextRequest, NextResponse } from "next/server";
import { requireInvoiceUser, canSeeInvoice, invoiceRole, logOnLead, money } from "@/lib/invoice-api";
import { audit } from "@/lib/audit";
import { applyAdvance, getInvoice, openAdvances } from "@/lib/invoice-db";

type Ctx = { params: Promise<{ id: string }> };

/** The customer's advance receipts not yet adjusted, for this invoice. */
export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const inv = getInvoice(id);
  if (!inv || !canSeeInvoice(auth.user, inv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ advances: invoiceRole(auth.user) === "sales" ? [] : openAdvances(id) });
}

/** { receiptId, amount? (paise) } — set an advance off against this invoice. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  if (invoiceRole(auth.user) === "sales") return NextResponse.json({ error: "Ask an accountant to adjust advances" }, { status: 403 });
  const { id } = await params;
  const inv = getInvoice(id);
  if (!inv || !canSeeInvoice(auth.user, inv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const receiptId = typeof body.receiptId === "string" ? body.receiptId : "";
  const amount = body.amount === undefined || body.amount === "" ? undefined : Math.round(Number(body.amount));
  if (amount !== undefined && (!Number.isFinite(amount) || amount <= 0)) return NextResponse.json({ error: "Enter the amount to adjust" }, { status: 400 });
  const err = applyAdvance(id, receiptId, amount);
  if (err) return NextResponse.json({ error: err }, { status: 400 });
  const after = getInvoice(id)!;
  const adj = after.payments.filter((p) => p.receiptId === receiptId).at(-1);
  audit(auth.user.id, "invoice.advance", `${inv.number} · ${adj?.reference ?? ""} · ${(adj?.amount ?? 0) / 100}`);
  logOnLead(inv, auth.user.id, `advance ${adj?.reference ?? ""} of ${money(adj?.amount ?? 0)} adjusted`);
  return NextResponse.json(after, { status: 201 });
}
