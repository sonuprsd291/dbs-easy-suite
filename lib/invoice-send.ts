/**
 * Sending a quote or invoice to the customer by email (with the PDF) or WhatsApp (with the link).
 * Used by the Send button, recurring invoices and automations, so all three say the same thing.
 */
import { getBrand } from "@/lib/config";
import { parseInvoiceRecipients, type RecipientInput } from "@/lib/invoice-recipients";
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

/** The exact email and WhatsApp text a customer gets, for the Send dialog's preview. */
export function documentMessages(inv: InvoiceFull, base?: string) {
  const { label, from, amountLine } = lines(inv);
  const link = publicLink(inv, base);
  return {
    link,
    email: { subject: `${label} ${inv.number} from ${from}`, text: `Hello ${inv.customerName},\n\nPlease find ${label.toLowerCase()} ${inv.number} from ${from} attached.\n${amountLine}\n\nView online: ${link}\n\nThank you,\n${from}` },
    whatsapp: { text: `Hello ${inv.customerName}, here is your ${label.toLowerCase()} ${inv.number} from ${from.replace(/\.$/, "")}.\n${amountLine}\n${link}` },
  };
}

export type SendResult = { ok: true; to: string } | { ok: false; error: string; waLink?: string };

type EmailResult = { ok: true; to: string; sentRecipients: string[]; failedRecipients: string[] }
  | { ok: false; error: string; status: 400 | 502 };

export async function emailDocument(inv: InvoiceFull, to?: string | RecipientInput | null, base?: string): Promise<EmailResult> {
  const input = typeof to === "object" && to !== null ? to : { to: to?.trim() || inv.customerEmail };
  const parsed = parseInvoiceRecipients(input);
  if (!parsed.recipients) return { ok: false, error: parsed.error, status: 400 };
  if (!isMailConfigured()) return { ok: false, status: 400, error: "Email isn't connected yet. An admin can add it in Settings → Email & push." };
  const { label, from, amountLine } = lines(inv);
  const msg = documentMessages(inv, base);
  const { link } = msg, text = msg.email.text;
  const html = `<p>Hello ${escapeHtml(inv.customerName)},</p><p>Please find ${label.toLowerCase()} <b>${escapeHtml(inv.number)}</b> from ${escapeHtml(from)} attached.<br>${escapeHtml(amountLine)}</p><p><a href="${escapeHtml(link)}">View online</a></p><p>Thank you,<br>${escapeHtml(from)}</p>`;
  try {
    const pdf = await renderInvoicePdf(inv, { color: getBrand().color });
    const delivery = await sendMail({ to: parsed.recipients.to, cc: parsed.recipients.cc, bcc: parsed.recipients.bcc, subject: msg.email.subject, text, html, replyTo: inv.seller.email || undefined, attachments: [{ filename: `${inv.number.replace(/[^\w.-]+/g, "-")}.pdf`, content: pdf, contentType: "application/pdf" }] });
    const accepted = new Set(delivery.accepted.map((address: string) => address.toLowerCase()));
    const recipients = [...parsed.recipients.to, ...parsed.recipients.cc, ...parsed.recipients.bcc];
    const sentRecipients = recipients.filter(address => accepted.has(address.toLowerCase()));
    const failedRecipients = recipients.filter(address => !accepted.has(address.toLowerCase()));
    if (!sentRecipients.length) return { ok: false, error: "The mail server accepted none of the recipients.", status: 502 };
    return { ok: true, to: sentRecipients.join(", "), sentRecipients, failedRecipients };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Email failed", status: 502 };
  }
}

export async function whatsappDocument(inv: InvoiceFull, to?: string | null, base?: string): Promise<SendResult> {
  const phone = (to ?? "").trim() || inv.customerPhone || "";
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 8) return { ok: false, error: "Enter a phone number with country code" };
  const text = documentMessages(inv, base).whatsapp.text;
  // Click-to-chat link works even when the WhatsApp Business API can't send (outside the 24-hour window)
  const waLink = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  const r = await sendWhatsAppText(phone, text, undefined, inv.leadId ?? undefined);
  return r.ok ? { ok: true, to: phone } : { ok: false, error: r.error ?? "WhatsApp failed", waLink };
}
