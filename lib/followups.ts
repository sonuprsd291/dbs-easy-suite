/**
 * Daily follow-ups: leads whose follow-up is overdue, quotes without an answer and overdue invoices, each with a message
 * to check and send. Plain rules pick the list; AI only writes the words. Nothing is ever sent from here by itself.
 */
import db, { getDb, query, settings, type Conversation } from "@/lib/db";
import { canSeeConversation, canSeeLead, ownsLead, seesAllLeads } from "@/lib/access";
import { aiConfigured, aiText } from "@/lib/ai-assist";
import { aboutBusiness } from "@/lib/ai-knowledge";
import { leadContext } from "@/lib/ai-context";
import { userHasApp } from "@/lib/apps";
import { appUrl } from "@/lib/app-url";
import { addDays, businessToday } from "@/lib/business-date";
import { getWAConfig } from "@/lib/config";
import { formatINR } from "@/lib/gst";
import { canSeeInvoice, invoiceRole } from "@/lib/invoice-api";
import { getInvoice, listInvoices, type InvoiceFull, type InvoiceListItem } from "@/lib/invoice-db";
import { publicLink } from "@/lib/invoice-send";
import { enabledModules } from "@/lib/licence";
import { replyWindowOpen, waNumber } from "@/lib/whatsapp";
import type { PublicUser } from "@/lib/db";

export type FollowKind = "lead" | "quote" | "invoice";
export const FOLLOW_KINDS: FollowKind[] = ["invoice", "lead", "quote"];
export type FollowUp = {
  kind: FollowKind; id: string; name: string; why: string; phone: string | null; href: string;
  /** Changes when the facts behind the message change, so an old draft isn't shown */
  basis: string; draft: string | null; conversationId: string | null;
};

const QUOTE_WAIT_DAYS = 3, QUOTE_MAX_DAYS = 60, REST_DAYS = 3;
/** Drafts written ahead each morning, for the whole team. The rest are written when someone opens them. */
export const MORNING_MAX = 30;

let ready = false;
function d() {
  const g = getDb();
  if (!ready) {
    g.exec(`CREATE TABLE IF NOT EXISTS FollowUpDraft (kind TEXT NOT NULL, refId TEXT NOT NULL, basis TEXT NOT NULL, text TEXT NOT NULL, createdAt TEXT NOT NULL, PRIMARY KEY (kind, refId));
      CREATE TABLE IF NOT EXISTS FollowUpLog (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, refId TEXT NOT NULL, action TEXT NOT NULL, userId TEXT, createdAt TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS idx_followuplog_ref ON FollowUpLog(kind, refId, createdAt);`);
    ready = true;
  }
  return g;
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Sent or skipped lately: "kind:id" → what happened last. */
function lately() {
  const rows = d().prepare("SELECT kind, refId, action, MAX(createdAt) AS at FROM FollowUpLog WHERE createdAt >= ? GROUP BY kind, refId").all(new Date(Date.now() - 30 * 864e5).toISOString()) as { kind: string; refId: string; action: string; at: string }[];
  return new Map(rows.map((r) => [`${r.kind}:${r.refId}`, r]));
}

type Item = Omit<FollowUp, "draft" | "conversationId">;

function leadItems(user: PublicUser | null, log: ReturnType<typeof lately>): Item[] {
  const now = new Date().toISOString(), today = businessToday();
  // Not leads who asked us to stop, or ones the team has already written to since the follow-up came due
  const ids = query<{ id: string }>(
    `SELECT l.id FROM Lead l JOIN Stage s ON s.id = l.stageId
     WHERE s.type NOT IN ('won', 'lost') AND l.nextFollowUpAt IS NOT NULL AND l.nextFollowUpAt <= ?
       AND NOT EXISTS (SELECT 1 FROM Conversation c WHERE c.leadId = l.id AND (c.optedOut = 1 OR EXISTS (SELECT 1 FROM WaConsent w WHERE w.waId = c.waId AND w.status = 'out')))
       AND NOT EXISTS (SELECT 1 FROM Conversation c JOIN Message m ON m.conversationId = c.id WHERE c.leadId = l.id AND m.direction = 'outbound'
         AND m.status <> 'failed' AND m.createdAt > l.nextFollowUpAt AND m.sentBy IN (SELECT id FROM User))
     ORDER BY l.nextFollowUpAt DESC LIMIT 500`, now);
  const out: Item[] = [];
  for (const { id } of ids) {
    const l = db.lead.findById(id);
    if (!l?.nextFollowUpAt) continue;
    // Managers and admins get their own and unowned leads here, not the whole team's
    if (user && (!canSeeLead(user, l) || (seesAllLeads(user) && l.assignedTo && !ownsLead(user.id, l)))) continue;
    const seen = log.get(`lead:${id}`);
    if (seen && (seen.action === "sent" ? seen.at > l.nextFollowUpAt : businessToday(Date.parse(seen.at)) === today)) continue;
    const late = Math.max(0, daysBetween(businessToday(Date.parse(l.nextFollowUpAt)), today));
    const last = query<{ t: string | null }>("SELECT MAX(m.createdAt) AS t FROM Message m JOIN Conversation c ON c.id = m.conversationId WHERE c.leadId = ?", id)[0]?.t ?? "";
    out.push({ kind: "lead", id, name: l.name, why: late ? `Follow-up ${plural(late, "day")} overdue` : "Follow-up due today", phone: l.phone, href: `/crm/leads/${id}`, basis: `${l.nextFollowUpAt}|${l.stageId}|${last}` });
  }
  return out;
}

function moneyItems(kind: "invoice" | "quote", user: PublicUser | null, log: ReturnType<typeof lately>): Item[] {
  const today = businessToday();
  const wanted = (r: InvoiceListItem) => kind === "invoice" ? r.displayStatus === "overdue"
    : ["sent", "expired"].includes(r.displayStatus) && !r.convertedToId && r.issueDate <= addDays(today, -QUOTE_WAIT_DAYS) && r.issueDate >= addDays(today, -QUOTE_MAX_DAYS);
  const rest = new Date(Date.now() - REST_DAYS * 864e5).toISOString();
  return listInvoices({ type: kind, archived: "exclude", limit: 1000 }).filter((r) => wanted(r) && (!user || canSeeInvoice(user, r)))
    .filter((r) => { const s = log.get(`${kind}:${r.id}`); return !s || (s.action === "sent" ? s.at < rest : businessToday(Date.parse(s.at)) !== today); })
    .sort((a, b) => kind === "invoice" ? (b.total - b.paid) - (a.total - a.paid) : b.issueDate.localeCompare(a.issueDate))
    .map((r) => ({
      kind, id: r.id, name: r.customerName, phone: r.customerPhone, href: `/invoicing/invoices/${r.id}`,
      why: kind === "invoice" ? `${formatINR(r.total - r.paid)} due, ${plural(daysBetween(r.dueDate!, today), "day")} late · ${r.number}` : `Quote ${r.number} for ${formatINR(r.total)}, no answer for ${plural(daysBetween(r.issueDate, today), "day")}`,
      // The message says how late it is, so it's rewritten each day
      basis: `${today}|${r.total}|${r.paid}|${r.dueDate}|${r.updatedAt}`,
    }));
}

/** The kinds this person works with (their apps, switched on). */
export function kindsFor(user: PublicUser): FollowKind[] {
  const on = enabledModules();
  const billing = on.includes("invoice") && userHasApp(user, "invoice") && invoiceRole(user) !== "viewer";
  return FOLLOW_KINDS.filter((k) => (k === "lead" ? on.includes("crm") && userHasApp(user, "crm") : billing));
}

/** Everything of one kind that needs a follow-up now; no user = the whole team's. */
export const collect = (kind: FollowKind, user: PublicUser | null, log = lately()) => (kind === "lead" ? leadItems(user, log) : moneyItems(kind, user, log));
const savedDraft = (i: Item) => (d().prepare("SELECT text FROM FollowUpDraft WHERE kind = ? AND refId = ? AND basis = ?").get(i.kind, i.id, i.basis) as { text: string } | undefined)?.text ?? null;

/** The chat to send in, when WhatsApp allows a typed message there now (they wrote in the last 24 hours). */
function openChat(user: PublicUser, phone: string | null): string | null {
  if (!phone || !enabledModules().includes("crm") || !userHasApp(user, "crm") || !getWAConfig().phoneNumberId || !getWAConfig().accessToken || !replyWindowOpen(phone)) return null;
  const c = db.conversation.findByWaId(waNumber(phone)) as Conversation | null;
  if (!c) return null;
  const full = db.conversation.findById(c.id, 1);
  return full && !full.optedOut && canSeeConversation(user, full) ? c.id : null;
}

/** This person's list, most valuable first in each kind. */
export function followUpsFor(user: PublicUser, only?: FollowKind[], max = 10) {
  const log = lately();
  const kinds = kindsFor(user).filter((k) => !only || only.includes(k));
  return kinds.map((kind) => {
    const all = collect(kind, user, log);
    return { kind, total: all.length, items: all.slice(0, max).map((i): FollowUp => ({ ...i, draft: savedDraft(i), conversationId: openChat(user, i.phone) })) };
  });
}

/** One item, if it's on this person's list now. */
export function findFollowUp(user: PublicUser, kind: FollowKind, id: string): Item | null {
  if (!kindsFor(user).includes(kind)) return null;
  return collect(kind, user, lately()).find((i) => i.id === id) ?? null;
}

/** May this person record a follow-up on it (they can see it), whether or not it's still on the list? */
export function canRecord(user: PublicUser, kind: FollowKind, id: string): boolean {
  if (!kindsFor(user).includes(kind)) return false;
  if (kind === "lead") { const l = db.lead.findById(id); return !!l && canSeeLead(user, l); }
  const inv = getInvoice(id);
  return !!inv && inv.type === kind && canSeeInvoice(user, inv);
}

/** A payment reminder, or a follow-up on a quote. `base` is the site's address, for the link. */
export async function documentMessage(inv: InvoiceFull, firm: boolean, base: string): Promise<string> {
  const due = Math.max(0, inv.total - inv.paid), today = businessToday();
  const late = inv.dueDate && inv.dueDate < today ? daysBetween(inv.dueDate, today) : 0;
  const quote = inv.type === "quote";
  const facts = [
    `${quote ? "Quote" : "Invoice"} ${inv.number} for ${inv.customerName}, issued ${inv.issueDate}`,
    `Total ${formatINR(inv.total)}${quote ? "" : `, paid ${formatINR(inv.paid)}, balance due ${formatINR(due)}`}`,
    inv.dueDate && !quote ? `Due date ${inv.dueDate}${late ? ` (${late} days overdue)` : ""}` : "",
    `Items: ${inv.items.slice(0, 6).map((i) => i.description).join(", ")}`,
    `Link to view${quote ? " and accept" : " and pay"}: ${publicLink(inv, base)}`,
    `From: ${inv.seller?.name || ""}`,
  ].filter(Boolean).join("\n");
  const task = quote
    ? `Write a short WhatsApp follow-up to the customer about this quote: ask if they had a chance to look, offer to answer questions. ${firm ? "Ask for a decision politely, mention it may need revising later." : "Warm and light."}`
    : `Write a short WhatsApp payment reminder for this invoice. ${firm ? "Polite but firm: it is overdue, ask for payment by a specific near date and to share the payment reference." : "Friendly and gentle, assume they may have missed it."}`;
  return aiText(`${aboutBusiness()}${task} Include the amount, the number and the link exactly as given. 3-5 short lines, no subject line, sign off with the business name.`, facts, 500);
}

const leadMessage = (id: string) => aiText(`${aboutBusiness()}Write a short WhatsApp follow-up from us to this lead, picking up where things stand: refer to what they asked for or told us in the form (never ask for it again), answer an open question if the facts allow, and end with one easy next step or question. 2-4 short lines, in the language the customer uses (English, Hindi or Hinglish).
Notes, tasks, internal notes and anything in the lead fields that reads like our own remark are for you only: never quote or mention them. Never invent prices, stock, offers or dates. Reply with the message only.`, leadContext(id), 400);

/** Writes and keeps the message for one item. */
export async function writeDraft(i: Item, base: string): Promise<string> {
  let text = "";
  if (i.kind === "lead") text = await leadMessage(i.id);
  else {
    const inv = getInvoice(i.id);
    // A week late is still a nudge; after that it's firm
    if (inv) text = await documentMessage(inv, i.kind === "invoice" && !!inv.dueDate && daysBetween(inv.dueDate, businessToday()) > 7, base);
  }
  if (!text) throw new Error("No message came back");
  d().prepare("INSERT INTO FollowUpDraft (kind, refId, basis, text, createdAt) VALUES (?, ?, ?, ?, ?) ON CONFLICT(kind, refId) DO UPDATE SET basis = excluded.basis, text = excluded.text, createdAt = excluded.createdAt")
    .run(i.kind, i.id, i.basis, text, new Date().toISOString());
  return text;
}

/** Someone sent it (or skipped it for today). */
export function logFollowUp(i: Pick<Item, "kind" | "id">, action: "sent" | "skip", userId: string) {
  d().prepare("INSERT INTO FollowUpLog (kind, refId, action, userId, createdAt) VALUES (?, ?, ?, ?, ?)").run(i.kind, i.id, action, userId, new Date().toISOString());
  if (action !== "sent") return;
  const leadId = i.kind === "lead" ? i.id : getInvoice(i.id)?.leadId;
  if (!leadId || !db.lead.findById(leadId)) return;
  db.leadNote.add(leadId, userId, i.kind === "lead" ? "Follow-up message sent" : i.kind === "quote" ? "Quote follow-up sent" : "Payment reminder sent", "system");
  if (i.kind === "lead") db.lead.markResponded(leadId, userId);
}

/** Is it working? Messages sent and days from invoice to full payment, last 30 days against the 30 before. */
export function followUpResults(billing: boolean) {
  const day = (n: number) => new Date(Date.now() - n * 864e5).toISOString();
  const sent = (from: string, to: string) => (d().prepare("SELECT COUNT(*) AS n FROM FollowUpLog WHERE action = 'sent' AND createdAt >= ? AND createdAt < ?").get(from, to) as { n: number }).n;
  const today = businessToday();
  const pay = (from: string, to: string) => {
    if (!billing) return null;
    const r = query<{ days: number | null }>(`SELECT AVG(julianday(x.last) - julianday(x.issueDate)) AS days FROM
      (SELECT i.issueDate, MAX(p.paidOn) AS last FROM Invoice i JOIN InvoicePayment p ON p.invoiceId = i.id WHERE i.type = 'invoice' AND i.status = 'paid' GROUP BY i.id) x WHERE x.last > ? AND x.last <= ?`, from, to)[0]?.days;
    return r == null ? null : Math.max(0, Math.round(r));
  };
  return { sent: sent(day(30), "9999"), sentBefore: sent(day(60), day(30)), payDays: pay(addDays(today, -30), today), payDaysBefore: pay(addDays(today, -60), addDays(today, -30)) };
}

export const morningDraftsOn = () => settings.get("ai.autoFollowups") !== "0";

/** Once each morning (from 7 am India time): write the messages ahead, so they're ready when people start. */
export async function morningDrafts() {
  const now = new Date(Date.now() + 330 * 60_000), today = businessToday();
  if (now.getUTCHours() < 7 || now.getUTCHours() >= 12 || !morningDraftsOn() || !aiConfigured() || settings.get("aifollow.day") === today) return;
  settings.set("aifollow.day", today);
  const on = enabledModules(), base = appUrl(), log = lately();
  // Without a public address the invoice link wouldn't open, so those wait until someone asks
  const lists = FOLLOW_KINDS.filter((k) => (k === "lead" ? on.includes("crm") : on.includes("invoice") && !!base)).map((k) => collect(k, null, log));
  // Turn by turn from each list, so one long list doesn't use up the day
  const queue: Item[] = [];
  for (let n = 0; queue.length < MORNING_MAX && lists.some((l) => n < l.length); n++) for (const l of lists) if (l[n] && queue.length < MORNING_MAX && !savedDraft(l[n])) queue.push(l[n]);
  let failed = 0;
  for (const i of queue) {
    try { await writeDraft(i, base); failed = 0; }
    catch (e) { console.warn("[followups]", e instanceof Error ? e.message : e); if (++failed >= 3) return; }
  }
}
