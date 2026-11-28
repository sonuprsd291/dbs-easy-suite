/** Public (no sign-in) view of one invoice/quote by its secret link. The link is the credential. */
import { NextRequest, NextResponse } from "next/server";
import { notify } from "@/lib/notifications";
import { getByToken, getInvoiceAssets, respondToQuote } from "@/lib/invoice-db";
import { upiLink } from "@/lib/invoice-pdf";
import { canSeeInvoice, invoiceModuleOn } from "@/lib/invoice-api";
import { getSessionUser } from "@/lib/auth";
import { toPublicUser } from "@/lib/db";
import { invoiceExtras } from "@/lib/packs/hooks";

type Ctx = { params: Promise<{ token: string }> };

function shape(inv: NonNullable<ReturnType<typeof getByToken>>) {
  // No internal ids, no creator, no lead link
  const { contactId, companyId, leadId, createdBy, ...rest } = inv;
  void contactId; void companyId; void leadId; void createdBy;
  return { ...rest, upi: upiLink(inv), assets: getInvoiceAssets(), extras: invoiceExtras(inv) };
}

export async function GET(req: NextRequest, { params }: Ctx) {
  if (!invoiceModuleOn()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const inv = getByToken((await params).token);
  if (!inv) return NextResponse.json({ error: "Not found" }, { status: 404 });
  // A draft isn't the customer's yet; only someone signed in who can see it may preview it
  if (inv.status === "draft") {
    const u = getSessionUser(req);
    if (!u || !canSeeInvoice(toPublicUser(u), inv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json(shape(inv), { headers: { "Cache-Control": "private, no-store" } });
}

/** { accept: boolean } — the customer accepts or declines a quote. */
export async function POST(req: NextRequest, { params }: Ctx) {
  if (!invoiceModuleOn()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => null);
  if (typeof body?.accept !== "boolean") return NextResponse.json({ error: "Choose whether to accept or decline the quote" }, { status: 400 });
  const result = respondToQuote((await params).token, body.accept);
  if (!result) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { invoice, changed } = result;
  if (!changed && (invoice.archivedAt || invoice.status !== (body.accept ? "accepted" : "rejected"))) {
    return NextResponse.json({ error: "This quote is no longer open for a response" }, { status: 409 });
  }
  if (changed && invoice.createdBy) {
    notify([invoice.createdBy], { kind: "task", title: body.accept ? "Quote accepted" : "Quote declined", body: `${invoice.number} · ${invoice.customerName}`, url: `/invoicing/invoices/${invoice.id}` });
  }
  return NextResponse.json(shape(invoice), { headers: { "Cache-Control": "private, no-store" } });
}
