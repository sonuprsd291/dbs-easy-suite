/**
 * Sending a quote or invoice to the customer by email (with the PDF) or WhatsApp (with the link).
 * Used by the Send button, recurring invoices and automations, so all three say the same thing.
 */
import { getBrand } from "@/lib/config";
import { formatINR } from "@/lib/gst";
import type { InvoiceFull } from "@/lib/invoice-db";
import { renderInvoicePdf } from "@/lib/invoice-pdf";
import { escapeHtml, isMailConfigured, sendMail } from "@/lib/mailer";
import { sendWhatsAppText } from "@/lib/whatsapp";

export const appBase = () => (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
export const publicLink = (inv: InvoiceFull, base = appBase()) => `${base}/i/${inv.publicToken}`;

function lines(inv: InvoiceFull) {
  const isQuote = inv.type === "quote";
  const label = isQuote ? "Quotation" : "Invoice";
  const from = inv.seller.name || getBrand().name;
  const due = Math.max(0, inv.total - inv.paid);
  const amountLine = isQuote ? `Total: ${formatINR(inv.total)}` : `Amount due: ${formatINR(due)}${inv.dueDate ? ` by ${inv.dueDate}` : ""}`;
  return { label, from, amountLine };
}

export type SendResult = { ok: true; to: string } | { ok: false; error: string; waLink?: string };

export async function emailDocument(inv: InvoiceFull, to?: string | null, base?: string): Promise<SendResult> {
  const addr = (to ?? "").trim() || inv.customerEmail || "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) return { ok: false, error: "Enter a valid email address" };
  if (!isMailConfigured()) return { ok: false, error: "Email isn't connected yet. An admin can add it in Core settings → Email & push." };
  const { label, from, amountLine } = lines(inv);
  const link = publicLink(inv, base);
  const pdf = await renderInvoicePdf(inv, { color: getBrand().color });
  const text = `Hello ${inv.customerName},\n\nPlease find ${label.toLowerCase()} ${inv.number} from ${from} attached.\n${amountLine}\n\nView online: ${link}\n\nThank you,\n${from}`;
  const html = `<p>Hello ${escapeHtml(inv.customerName)},</p><p>Please find ${label.toLowerCase()} <b>${escapeHtml(inv.number)}</b> from ${escapeHtml(from)} attached.<br>${escapeHtml(amountLine)}</p><p><a href="${escapeHtml(link)}">View online</a></p><p>Thank you,<br>${escapeHtml(from)}</p>`;
  try {
    await sendMail({ to: addr, subject: `${label} ${inv.number} from ${from}`, text, html, replyTo: inv.seller.email || undefined, attachments: [{ filename: `${inv.number.replace(/[^\w.-]+/g, "-")}.pdf`, content: pdf, contentType: "application/pdf" }] });
    return { ok: true, to: addr };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Email failed" };
  }
}

export async function whatsappDocument(inv: InvoiceFull, to?: string | null, base?: string): Promise<SendResult> {
  const phone = (to ?? "").trim() || inv.customerPhone || "";
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 8) return { ok: false, error: "Enter a phone number with country code" };
  const { label, from, amountLine } = lines(inv);
  const text = `Hello ${inv.customerName}, here is your ${label.toLowerCase()} ${inv.number} from ${from}.\n${amountLine}\n${publicLink(inv, base)}`;
  // Click-to-chat link works even when the WhatsApp Business API can't send (outside the 24-hour window)
  const waLink = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  const r = await sendWhatsAppText(phone, text, undefined, inv.leadId ?? undefined);
  return r.ok ? { ok: true, to: phone } : { ok: false, error: r.error ?? "WhatsApp failed", waLink };
}
