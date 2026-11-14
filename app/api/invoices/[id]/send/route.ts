import { NextRequest, NextResponse } from "next/server";
import { requireInvoiceUser, canSeeInvoice, publicBase } from "@/lib/invoice-api";
import { audit } from "@/lib/audit";
import { getBrand } from "@/lib/config";
import { formatINR } from "@/lib/gst";
import { getInvoice, setStatus } from "@/lib/invoice-db";
import { renderInvoicePdf } from "@/lib/invoice-pdf";
import { isMailConfigured, sendMail, escapeHtml } from "@/lib/mailer";
import { sendWhatsAppText } from "@/lib/whatsapp";

type Ctx = { params: Promise<{ id: string }> };

/** { channel: "email" | "whatsapp" | "link", to?: string } — sends the PDF (email) or the public link (WhatsApp), and marks a draft as sent. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const inv = getInvoice(id);
  if (!inv || !canSeeInvoice(auth.user, inv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (inv.status === "cancelled") return NextResponse.json({ error: "This document is cancelled" }, { status: 400 });
  const body = await req.json().catch(() => ({}));
  const channel = body.channel;
  const link = `${publicBase(req)}/i/${inv.publicToken}`;
  const isQuote = inv.type === "quote";
  const label = isQuote ? "Quotation" : "Invoice";
  const from = inv.seller.name || getBrand().name;
  const due = Math.max(0, inv.total - inv.paid);
  const amountLine = isQuote ? `Total: ${formatINR(inv.total)}` : `Amount due: ${formatINR(due)}${inv.dueDate ? ` by ${inv.dueDate}` : ""}`;

  let result: Record<string, unknown> = { link };
  if (channel === "email") {
    const to = typeof body.to === "string" && body.to.trim() ? body.to.trim() : inv.customerEmail ?? "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return NextResponse.json({ error: "Enter a valid email address" }, { status: 400 });
    if (!isMailConfigured()) return NextResponse.json({ error: "Email isn't connected yet. An admin can add it in Core settings → Email & push." }, { status: 400 });
    const pdf = await renderInvoicePdf(inv, { color: getBrand().color });
    const text = `Hello ${inv.customerName},\n\nPlease find ${label.toLowerCase()} ${inv.number} from ${from} attached.\n${amountLine}\n\nView online: ${link}\n\nThank you,\n${from}`;
    const html = `<p>Hello ${escapeHtml(inv.customerName)},</p><p>Please find ${label.toLowerCase()} <b>${escapeHtml(inv.number)}</b> from ${escapeHtml(from)} attached.<br>${escapeHtml(amountLine)}</p><p><a href="${escapeHtml(link)}">View online</a></p><p>Thank you,<br>${escapeHtml(from)}</p>`;
    try {
      await sendMail({ to, subject: `${label} ${inv.number} from ${from}`, text, html, replyTo: inv.seller.email || undefined, attachments: [{ filename: `${inv.number.replace(/[^\w.-]+/g, "-")}.pdf`, content: pdf, contentType: "application/pdf" }] });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Email failed" }, { status: 502 });
    }
    result = { ...result, sentTo: to };
  } else if (channel === "whatsapp") {
    const phone = typeof body.to === "string" && body.to.trim() ? body.to.trim() : inv.customerPhone ?? "";
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 8) return NextResponse.json({ error: "Enter a phone number with country code" }, { status: 400 });
    const text = `Hello ${inv.customerName}, here is your ${label.toLowerCase()} ${inv.number} from ${from}.\n${amountLine}\n${link}`;
    // Click-to-chat link works even when the WhatsApp Business API can't send (outside the 24-hour window)
    result = { ...result, waLink: `https://wa.me/${digits}?text=${encodeURIComponent(text)}` };
    const r = await sendWhatsAppText(phone, text, undefined, inv.leadId ?? undefined);
    if (!r.ok) return NextResponse.json({ error: r.error, ...result }, { status: 502 });
    result = { ...result, sentTo: phone };
  } else if (channel !== "link") {
    return NextResponse.json({ error: "channel must be email, whatsapp or link" }, { status: 400 });
  }
  const updated = inv.status === "draft" ? setStatus(id, "sent") : inv;
  audit(auth.user.id, `${inv.type}.send.${channel}`, inv.number);
  return NextResponse.json({ ...result, invoice: updated });
}
