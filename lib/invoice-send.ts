/**
 * Sending a quote or invoice to the customer by email (with the PDF) or WhatsApp (with the link).
 * Used by the Send button, recurring invoices and automations, so all three say the same thing.
 */
import { getBrand, getWAConfig } from "@/lib/config";
import { enabledModules } from "@/lib/licence";
import { appUrl } from "@/lib/app-url";
import db, { getDb } from "@/lib/db";
import { getInvoice, getInvoiceDefaults } from "@/lib/invoice-db";
import { notify } from "@/lib/notifications";
import { fitParams, listWaTemplates } from "@/lib/wa-templates";
import { presetAutomationValues } from "@/lib/wa-template-presets";
import { parseInvoiceRecipients, type RecipientInput } from "@/lib/invoice-recipients";
import { formatINR } from "@/lib/gst";
import type { InvoiceFull } from "@/lib/invoice-db";
import { renderInvoicePdf } from "@/lib/invoice-pdf";
import { escapeHtml, isMailConfigured, sendMail } from "@/lib/mailer";
import { sendWhatsAppDocument, sendWhatsAppText, waNumber } from "@/lib/whatsapp";

export const appBase = () => appUrl();
export const publicLink = (inv: InvoiceFull, base = appBase()) => `${base}/i/${inv.publicToken}`;

/** 2026-12-22 → 22 Dec 2026 */
const niceDate = (d: string) => { const t = Date.parse(`${d}T00:00:00Z`); return Number.isNaN(t) ? d : new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }); };

function lines(inv: InvoiceFull) {
  const isQuote = inv.type === "quote";
  const label = isQuote ? "Quotation" : inv.type === "proforma" ? "Proforma invoice" : inv.type === "receipt" ? "Receipt" : "Invoice";
  const from = inv.seller.name || getBrand().name;
  const due = Math.max(0, inv.total - inv.paid);
  const amountLine = isQuote ? `Total: ${formatINR(inv.total)}`
    : inv.type === "receipt" ? `Advance received: ${formatINR(inv.total)}. Thank you!`
    : `Amount ${inv.type === "proforma" ? "payable" : "due"}: ${formatINR(due)}${inv.dueDate && inv.type !== "proforma" ? ` by ${niceDate(inv.dueDate)}` : ""}`;
  return { label, from, amountLine };
}

/** The business's own WhatsApp wording from Billing settings, filled in (null = use the built-in one) */
function waText(inv: InvoiceFull, link: string): string | null {
  const d = getInvoiceDefaults();
  // Their own wording is for invoices and quotes; proforma and receipts use the built-in one
  if (inv.type === "proforma" || inv.type === "receipt") return null;
  const raw = (inv.type === "quote" ? d.waTextQuote : d.waText).trim();
  if (!raw) return null;
  const due = Math.max(0, inv.total - inv.paid);
  const fill: Record<string, string> = { customer: inv.customerName, name: inv.customerName.split(/\s+/)[0] ?? "", number: inv.number, amount: formatINR(inv.type === "quote" ? inv.total : due), total: formatINR(inv.total), due: inv.dueDate ? niceDate(inv.dueDate) : "", link, business: inv.seller.name || getBrand().name };
  const out = raw.replace(/\{\{\s*(\w+)\s*\}\}/g, (_x, k: string) => fill[k] ?? "");
  return raw.includes("{{link}}") ? out : `${out}\n${link}`;
}

/** The exact email and WhatsApp text a customer gets, for the Send dialog's preview. */
export function documentMessages(inv: InvoiceFull, base?: string) {
  const { label, from, amountLine } = lines(inv);
  const link = publicLink(inv, base);
  return {
    link,
    email: { subject: `${label} ${inv.number} from ${from}`, text: `Hello ${inv.customerName},\n\nPlease find ${label.toLowerCase()} ${inv.number} from ${from} attached.\n${amountLine}\n\nView online: ${link}\n\nThank you,\n${from}` },
    whatsapp: { text: waText(inv, link) ?? `Hello ${inv.customerName}, here is your ${label.toLowerCase()} ${inv.number} from ${from.replace(/\.$/, "")}.\n${amountLine}\n${link}` },
  };
}

export type SendResult = { ok: true; to: string; delivery?: "delivered" | "pending"; viaTemplate?: boolean } | { ok: false; error: string; waLink?: string };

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

/** The customer messaged this number in the last 24 hours, so WhatsApp delivers a typed message. */
function replyWindowOpen(waId: string): boolean {
  const conv = db.conversation.findByWaId(waId);
  if (!conv) return false;
  const last = getDb().prepare("SELECT createdAt FROM Message WHERE conversationId = ? AND direction = 'inbound' AND COALESCE(sentBy, '') <> 'held' ORDER BY createdAt DESC LIMIT 1").get(conv.id) as { createdAt: string } | undefined;
  return !!last && Date.now() - Date.parse(last.createdAt) < 24 * 36e5 - 60_000;
}

/** Who to tell if WhatsApp later says it couldn't deliver an invoice message. */
let trackReady = false;
/** Sends the Send dialog is still waiting on: it reports their failure itself, so no notification too. */
const waiting = new Set<string>();
/** WhatsApp's reason for a failure reported while the Send dialog was waiting. */
const reasons = new Map<string, string>();
function track() {
  const g = getDb();
  if (!trackReady) {
    g.exec("CREATE TABLE IF NOT EXISTS InvoiceWaSend (waMessageId TEXT PRIMARY KEY, invoiceId TEXT NOT NULL, userId TEXT, phone TEXT, createdAt TEXT NOT NULL)");
    trackReady = true;
  }
  return g;
}

/** Called for every WhatsApp status update: a failed invoice message notifies whoever sent it. */
export function invoiceWaStatus(waMessageId: string, status: string, reason?: string) {
  if (status !== "failed") return;
  if (waiting.has(waMessageId)) { if (reason) reasons.set(waMessageId, reason); return; }
  const row = track().prepare("SELECT * FROM InvoiceWaSend WHERE waMessageId = ?").get(waMessageId) as { invoiceId: string; userId: string | null; phone: string | null } | undefined;
  if (!row) return;
  track().prepare("DELETE FROM InvoiceWaSend WHERE waMessageId = ?").run(waMessageId);
  const inv = getInvoice(row.invoiceId);
  const to = row.userId ?? inv?.createdBy;
  if (!inv || !to) return;
  void notify([to], { kind: "task", title: `WhatsApp not delivered: ${inv.number}`, body: `${inv.customerName}${row.phone ? ` (${row.phone})` : ""}${reason ? `: ${reason.replace(/[.\s]*$/, "")}` : ""}. Open the invoice and use Send again or Open in WhatsApp.`, url: `/invoicing/invoices/${inv.id}` });
}

/**
 * The approved template for a customer outside the 24-hour window (Billing settings → WhatsApp), with its
 * variables filled: a ready-made template by its own variables, any other in order customer, number, amount, link, business.
 */
async function windowTemplate(inv: InvoiceFull, link: string): Promise<NonNullable<Parameters<typeof sendWhatsAppText>[2]> | { error: string }> {
  if (inv.type === "invoice") { const r = await repairTemplate(inv); if (r) return r; }
  const d = getInvoiceDefaults();
  const [name, language = "en"] = (inv.type === "quote" ? d.waTemplateQuote : d.waTemplate).split("|");
  if (!name || name === "-") return { error: NOT_IN_WINDOW };
  const tpl = (await listWaTemplates().catch(() => [])).find((t) => t.name === name && t.language === language);
  if (!tpl) return { error: `${NOT_IN_WINDOW_SHORT} The WhatsApp template “${name}” isn't set up yet: use “Set up ready-made templates” in Billing settings → WhatsApp, or “Open in WhatsApp”.` };
  if (tpl.status !== "APPROVED") return { error: `${NOT_IN_WINDOW_SHORT} The WhatsApp template “${name}” is ${tpl.status.toLowerCase()} at Meta, not approved yet. Use “Open in WhatsApp” for now.` };
  const { from } = lines(inv);
  const token: Record<string, string> = { customer: inv.customerName, name: inv.customerName, number: inv.number, total: formatINR(inv.total), balance: formatINR(Math.max(0, inv.total - inv.paid)), link };
  const preset = presetAutomationValues(tpl, "invoice");
  const values = preset ? preset.map((v) => token[v.replace(/[{}]/g, "")] ?? "-") : [inv.customerName, inv.number, formatINR(Math.max(0, inv.total - inv.paid)), link, from];
  const params = await fitParams(name, language, values);
  const document = tpl.headerFormat === "DOCUMENT" ? { buf: await renderInvoicePdf(inv, { color: getBrand().color }), name: `${inv.number.replace(/[^\w.-]+/g, "-")}.pdf` } : undefined;
  return { name, language, params, document };
}

/**
 * A repair business already picked its invoice / paid-invoice templates (Settings → Repair jobs → PDFs on WhatsApp):
 * use the same one here, so "Send on WhatsApp" on the invoice works like Send on the job. Null when there isn't one.
 */
async function repairTemplate(inv: InvoiceFull): Promise<NonNullable<Parameters<typeof sendWhatsAppText>[2]> | null> {
  if (!(enabledModules() as string[]).includes("repair")) return null;
  const { repairSettings } = await import("@/lib/packs/repair/settings");
  const { DEFAULT_DOC_VALUES, deviceName } = await import("@/lib/packs/repair/shared");
  const { repairDb } = await import("@/lib/packs/repair/db");
  const paid = inv.total > 0 && inv.paid >= inv.total;
  const cfg = repairSettings().docs[paid ? "paid" : "invoice"];
  if (!cfg?.template) return null;
  const tpl = (await listWaTemplates().catch(() => [])).find((t) => t.name === cfg.template && t.language === cfg.lang);
  if (!tpl || tpl.status !== "APPROVED") return null;
  const lead = inv.leadId ? db.lead.findById(inv.leadId) : null;
  const jobs = inv.leadId ? repairDb.list({ leadId: inv.leadId }).filter((j) => j.invoiceId === inv.id) : [];
  const vals: Record<string, string> = {
    name: ((lead?.name || inv.customerName || "").trim().split(/\s+/)[0]) || "there", ref: inv.number,
    amount: formatINR(paid ? inv.total : Math.max(0, inv.total - inv.paid)), code: jobs.map((j) => j.code).join(", "), device: jobs.map((j) => deviceName(j)).join(", "), branch: "",
  };
  const order = cfg.params?.length ? cfg.params : DEFAULT_DOC_VALUES;
  const params = await fitParams(cfg.template, cfg.lang, order.map((k) => vals[k] || "-"));
  const document = tpl.headerFormat === "DOCUMENT" ? { buf: await renderInvoicePdf(inv, { color: getBrand().color }), name: `${inv.number.replace(/[^\w.-]+/g, "-")}.pdf` } : undefined;
  return { name: cfg.template, language: cfg.lang, params, document };
}

const NOT_IN_WINDOW_SHORT = "This customer hasn't messaged your WhatsApp number in the last 24 hours, so WhatsApp won't deliver a typed message.";
const NOT_IN_WINDOW = `${NOT_IN_WINDOW_SHORT} Use “Open in WhatsApp”, or pick a template in Billing settings → WhatsApp.`;

/**
 * WhatsApp the link. Within the customer's 24-hour reply window: a typed message. Outside it: the approved
 * template from Billing settings (if any), else nothing is sent and the error says why. After sending it waits
 * a few seconds for WhatsApp's verdict; a failure reported later notifies `userId` (or the invoice's creator).
 */
export async function whatsappDocument(inv: InvoiceFull, to?: string | null, base?: string, opts: { userId?: string | null } = {}): Promise<SendResult> {
  const phone = (to ?? "").trim() || inv.customerPhone || "";
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 8) return { ok: false, error: "Enter a phone number with country code" };
  const msg = documentMessages(inv, base);
  const text = msg.whatsapp.text;
  // Click-to-chat link works even when the WhatsApp Business API can't send (outside the 24-hour window)
  const waLink = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  let template: Parameters<typeof sendWhatsAppText>[2];
  if (getWAConfig().phoneNumberId && !replyWindowOpen(waNumber(phone))) {
    const picked = await windowTemplate(inv, msg.link);
    if ("error" in picked) return { ok: false, error: picked.error, waLink };
    template = picked;
  }
  // Inside the reply window: the PDF itself, with the message (and its link) as the caption
  const r = !template && getWAConfig().phoneNumberId
    ? await sendWhatsAppDocument(phone, text, { buf: await renderInvoicePdf(inv, { color: getBrand().color }), name: `${inv.number.replace(/[^\w.-]+/g, "-")}.pdf` }, inv.leadId ?? undefined, opts.userId ?? undefined)
    : await sendWhatsAppText(phone, text, template, inv.leadId ?? undefined, opts.userId ?? undefined);
  if (!r.ok) return { ok: false, error: r.error ?? "WhatsApp failed", waLink };
  if (r.waMessageId) {
    track().prepare("INSERT OR REPLACE INTO InvoiceWaSend (waMessageId, invoiceId, userId, phone, createdAt) VALUES (?,?,?,?,?)").run(r.waMessageId, inv.id, opts.userId ?? null, phone, new Date().toISOString());
    // WhatsApp answers "accepted" first; delivered / failed arrives a moment later through the webhook
    waiting.add(r.waMessageId);
    try { for (let i = 0; i < 8; i++) {
      await new Promise((res) => setTimeout(res, 1000));
      const st = db.message.findByWaId(r.waMessageId)?.status;
      if (st === "failed") {
        track().prepare("DELETE FROM InvoiceWaSend WHERE waMessageId = ?").run(r.waMessageId);
        const why = reasons.get(r.waMessageId); reasons.delete(r.waMessageId);
        return { ok: false, error: `WhatsApp couldn't deliver it${why ? `: ${why.replace(/[.\s]*$/, "")}.` : "."} Use “Open in WhatsApp” instead.`, waLink };
      }
      if (st === "delivered" || st === "read") return { ok: true, to: phone, delivery: "delivered", viaTemplate: !!template };
    } } finally { waiting.delete(r.waMessageId); }
    // One last look: a failure that landed as we stopped waiting
    if (db.message.findByWaId(r.waMessageId)?.status === "failed") invoiceWaStatus(r.waMessageId, "failed");
  }
  return { ok: true, to: phone, delivery: "pending", viaTemplate: !!template };
}
