/** Public (no sign-in) view of one invoice/quote by its secret link. The link is the credential. */
import { NextRequest, NextResponse } from "next/server";
import { notify } from "@/lib/notifications";
import { getByToken, getInvoiceAssets, respondToQuote } from "@/lib/invoice-db";
import { upiLink } from "@/lib/invoice-pdf";
import { invoiceModuleOn } from "@/lib/invoice-api";

type Ctx = { params: Promise<{ token: string }> };

function shape(inv: NonNullable<ReturnType<typeof getByToken>>) {
  // No internal ids, no creator, no lead link
  const { contactId, companyId, leadId, createdBy, ...rest } = inv;
  void contactId; void companyId; void leadId; void createdBy;
  return { ...rest, upi: upiLink(inv), assets: getInvoiceAssets() };
}

export async function GET(_req: NextRequest, { params }: Ctx) {
  if (!invoiceModuleOn()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const inv = getByToken((await params).token);
  if (!inv || inv.status === "draft") return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(shape(inv), { headers: { "Cache-Control": "private, no-store" } });
}

/** { accept: boolean } — the customer accepts or declines a quote. */
export async function POST(req: NextRequest, { params }: Ctx) {
  if (!invoiceModuleOn()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const token = (await params).token;
  const before = getByToken(token);
  if (!before || before.type !== "quote" || before.status === "draft") return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (before.convertedToId || before.status === "accepted" || before.status === "rejected") return NextResponse.json(shape(before));
  const { accept } = await req.json().catch(() => ({}));
  const after = respondToQuote(token, accept === true);
  if (!after) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (before.createdBy) {
    notify([before.createdBy], { kind: "task", title: accept === true ? "Quote accepted" : "Quote declined", body: `${after.number} · ${after.customerName}`, url: `/invoicing/invoices/${after.id}` });
  }
  return NextResponse.json(shape(after));
}
