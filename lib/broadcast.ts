/**
 * WhatsApp broadcasts: one approved template sent to a filtered list of leads, one by one in the background.
 * Each send also lands in that person's chat. Delivery and read ticks come back through the webhook,
 * and a reply within three days counts as "replied". People who replied STOP are always left out.
 */
import { createId } from "@paralleldrive/cuid2";
import { getBrand } from "@/lib/config";
import { enabledModules } from "@/lib/licence";
import { getSeller } from "@/lib/invoice-db";
import db, { getDb, type FullLead } from "./db";
import { DEFAULT_COUNTRY_CODE } from "./config";
import { parseTags } from "./tags";
import { sendWhatsAppText } from "./whatsapp";
import { isOptedOut, optedOutSet, setConsent } from "./wa-consent";
import { costOf, overCap, quietNow, stopHere, waSettings } from "./wa-marketing-rules";

export type Audience = {
  stageIds?: string[]; sources?: string[]; owners?: string[]; // owner ids, "none" = unassigned
  tags?: string[]; createdDays?: number; chattedOnly?: boolean;
};
export type BroadcastTemplate = { name: string; language: string; params: string[] };
export type BroadcastRow = {
  id: string; name: string; template: string; audience: string; status: "draft" | "scheduled" | "sending" | "paused" | "done" | "cancelled";
  total: number; createdBy: string | null; createdAt: string; finishedAt: string | null;
  /** "whatsapp" = made in the WhatsApp app; "sequence" = holds the sends of an automated sequence (lib/wa-sequences.ts); empty = the CRM's own Broadcasts page */
  app: string | null; scheduledAt: string | null; startedAt: string | null; note: string | null; updatedAt: string | null;
};
export type Counts = { queued: number; sent: number; delivered: number; read: number; failed: number; replied: number; skipped: number };

/** Digits WhatsApp can send to: a bare 10-digit number gets the default country code. */
export function waNumber(phone: string | null | undefined): string | null {
  let d = (phone ?? "").replace(/\D/g, "").replace(/^00/, "");
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) d = DEFAULT_COUNTRY_CODE + d;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

export function cleanAudience(a: unknown): Audience {
  const o = (a && typeof a === "object" ? a : {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean).slice(0, 100) : undefined);
  const days = Number(o.createdDays);
  return {
    stageIds: list(o.stageIds), sources: list(o.sources), owners: list(o.owners), tags: list(o.tags),
    createdDays: Number.isFinite(days) && days > 0 ? Math.min(Math.round(days), 3650) : undefined,
    chattedOnly: o.chattedOnly === true,
  };
}

/** Who a broadcast would reach, and who is left out and why. `visible` limits it to leads this user may see. */
export function resolveAudience(a: Audience, visible: (l: FullLead) => boolean) {
  const d = getDb();
  const optedOut = optedOutSet();
  const chatted = new Set((d.prepare("SELECT DISTINCT c.waId FROM Conversation c JOIN Message m ON m.conversationId = c.id WHERE m.direction = 'inbound'").all() as { waId: string }[]).map((r) => r.waId));
  const since = a.createdDays ? Date.now() - a.createdDays * 864e5 : 0;
  const tagSet = new Set((a.tags ?? []).map((t) => t.toLowerCase()));
  const leads = d.prepare("SELECT * FROM Lead ORDER BY createdAt DESC").all() as FullLead[];
  const seen = new Set<string>();
  const out: { leadId: string; name: string; phone: string }[] = [];
  const skipped = { noPhone: 0, optedOut: 0, duplicate: 0, neverChatted: 0 };
  for (const l of leads) {
    if (!visible(l)) continue;
    if (a.stageIds?.length && !a.stageIds.includes(l.stageId)) continue;
    if (a.sources?.length && !a.sources.includes(l.source ?? "")) continue;
    if (a.owners?.length && !a.owners.includes(l.assignedTo ?? "none")) continue;
    if (tagSet.size && !parseTags(l.tags).some((t) => tagSet.has(t.toLowerCase()))) continue;
    if (since && Date.parse(l.createdAt) < since) continue;
    const phone = waNumber(l.phone);
    if (!phone) { skipped.noPhone++; continue; }
    if (seen.has(phone)) { skipped.duplicate++; continue; }
    seen.add(phone);
    if (optedOut.has(phone)) { skipped.optedOut++; continue; }
    if (a.chattedOnly && !chatted.has(phone)) { skipped.neverChatted++; continue; }
    out.push({ leadId: l.id, name: l.name, phone });
  }
  return { recipients: out, skipped };
}

/** {{name}}, {{first_name}}, {{company}}, {{phone}}, {{business}} in a template value, for one lead. */
export function fillFor(text: string, lead: { name: string; company?: string | null; phone?: string | null }, extra: Record<string, string> = {}) {
  const vars: Record<string, string> = { name: lead.name, first_name: lead.name.trim().split(/\s+/)[0] ?? "", company: lead.company ?? "", phone: lead.phone ?? "", business: getSeller().name || getBrand().name, ...extra };
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => (k in vars ? vars[k] : m));
}

export function createBroadcast(name: string, template: BroadcastTemplate, audience: Audience, recipients: { leadId: string; name: string; phone: string }[], userId: string): BroadcastRow {
  const d = getDb();
  const id = createId();
  const now = new Date().toISOString();
  d.transaction(() => {
    d.prepare("INSERT INTO Broadcast (id, name, template, audience, status, total, createdBy, createdAt) VALUES (?, ?, ?, ?, 'sending', ?, ?, ?)")
      .run(id, name, JSON.stringify(template), JSON.stringify(audience), recipients.length, userId, now);
    const ins = d.prepare("INSERT INTO BroadcastRecipient (id, broadcastId, leadId, name, phone) VALUES (?, ?, ?, ?, ?)");
    for (const r of recipients) ins.run(createId(), id, r.leadId, r.name, r.phone);
  })();
  startWorker(id);
  return d.prepare("SELECT * FROM Broadcast WHERE id = ?").get(id) as BroadcastRow;
}

export function counts(id: string): Counts {
  const rows = getDb().prepare("SELECT status, COUNT(*) AS n, SUM(repliedAt IS NOT NULL) AS r FROM BroadcastRecipient WHERE broadcastId = ? GROUP BY status").all(id) as { status: string; n: number; r: number }[];
  const c: Counts = { queued: 0, sent: 0, delivered: 0, read: 0, failed: 0, replied: 0, skipped: 0 };
  for (const r of rows) { if (r.status in c) c[r.status as keyof Counts] = r.n; c.replied += r.r || 0; }
  return c;
}

export function listBroadcasts(): (BroadcastRow & { counts: Counts; createdByName: string | null })[] {
  resumeWorkers();
  const rows = getDb().prepare("SELECT b.*, u.name AS createdByName FROM Broadcast b LEFT JOIN User u ON u.id = b.createdBy WHERE b.status IN ('sending', 'done', 'cancelled') ORDER BY b.createdAt DESC LIMIT 100").all() as (BroadcastRow & { createdByName: string | null })[];
  return rows.map((r) => ({ ...r, counts: counts(r.id) }));
}

export function recipientsOf(id: string) {
  return getDb().prepare("SELECT id, leadId, name, phone, status, error, sentAt, repliedAt FROM BroadcastRecipient WHERE broadcastId = ? ORDER BY sentAt IS NULL, sentAt, rowid").all(id) as
    { id: string; leadId: string | null; name: string | null; phone: string; status: string; error: string | null; sentAt: string | null; repliedAt: string | null }[];
}

export function cancelBroadcast(id: string) {
  const d = getDb();
  d.prepare("UPDATE Broadcast SET status = 'cancelled', finishedAt = ? WHERE id = ? AND status = 'sending'").run(new Date().toISOString(), id);
}

// ---- Sending ----

const g = globalThis as unknown as { __bcRunning?: Set<string> };
const running = (g.__bcRunning ??= new Set<string>());
const GAP_MS = Number(process.env.BROADCAST_GAP_MS) || 300; // ~3 a second, well under Meta's limits

export function resumeWorkers() {
  for (const r of getDb().prepare("SELECT id FROM Broadcast WHERE status = 'sending'").all() as { id: string }[]) startWorker(r.id);
}

export function startWorker(id: string) {
  if (running.has(id)) return;
  running.add(id);
  void work(id).catch((e) => console.error("[broadcast]", e)).finally(() => running.delete(id));
}

async function work(id: string) {
  const d = getDb();
  const b = d.prepare("SELECT * FROM Broadcast WHERE id = ?").get(id) as BroadcastRow | undefined;
  if (!b) return;
  const tpl = JSON.parse(b.template) as BroadcastTemplate;
  const next = d.prepare("SELECT * FROM BroadcastRecipient WHERE broadcastId = ? AND status = 'queued' ORDER BY rowid LIMIT 1");
  const mark = d.prepare("UPDATE BroadcastRecipient SET status = ?, waMessageId = ?, error = ?, sentAt = ? WHERE id = ?");
  const own = b.app === "whatsapp"; // made in the WhatsApp app: quiet hours, the weekly limit and stopping when nothing gets through
  let failedInRow = 0;
  for (;;) {
    const st = (d.prepare("SELECT status FROM Broadcast WHERE id = ?").get(id) as { status: string } | undefined)?.status;
    if (st !== "sending") return;
    const rules = own ? waSettings() : null;
    if (rules && (quietNow(rules) || !enabledModules().includes("whatsapp"))) return; // the minute-by-minute check carries on later
    const r = next.get(id) as { id: string; leadId: string | null; contactId: string | null; company: string | null; name: string | null; phone: string } | undefined;
    if (!r) break;
    // Skip anyone who opted out after the list was made
    if (isOptedOut(r.phone)) { mark.run(own ? "skipped" : "failed", null, own ? "Opted out" : "Replied STOP", own ? null : new Date().toISOString(), r.id); continue; }
    if (rules && overCap(r.phone, rules.maxPerWeek)) { mark.run("skipped", null, "Already had enough broadcasts this week", null, r.id); continue; }
    const lead = r.leadId ? db.lead.findById(r.leadId) : null;
    const name = lead?.name ?? r.name ?? "";
    // A lead saved from a chat can be named by its number: "Hi there" reads better than "Hi +9198…"
    const who = { name: own && !/\p{L}/u.test(name) ? "there" : name, company: lead?.company ?? r.company, phone: lead?.phone ?? r.phone };
    const params = tpl.params.map((p) => fillFor(p, who));
    const res = await sendWhatsAppText(r.phone, `[Template ${tpl.name}] ${params.join(" | ")}`, { name: tpl.name, language: tpl.language, params }, r.leadId ?? undefined, "broadcast");
    mark.run(res.ok ? "sent" : "failed", res.ok ? res.waMessageId : null, res.ok ? null : res.error.slice(0, 300), new Date().toISOString(), r.id);
    failedInRow = res.ok ? 0 : failedInRow + 1;
    if (own && !res.ok && stopHere(failedInRow)) {
      d.prepare("UPDATE Broadcast SET status = 'paused', note = ? WHERE id = ? AND status = 'sending'").run(`Paused after ${failedInRow} messages in a row didn't go. WhatsApp said: ${res.error.slice(0, 200)}`, id);
      return;
    }
    await new Promise((ok) => setTimeout(ok, GAP_MS));
  }
  d.prepare("UPDATE Broadcast SET status = 'done', finishedAt = ? WHERE id = ? AND status = 'sending'").run(new Date().toISOString(), id);
}

// ---- Webhook hooks ----

const RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3 };

/** A delivery/read/failed tick for a message we sent. `why` and Meta's `code` come with a failure. */
export function onStatus(waMessageId: string, status: string, why?: string | null, code?: number) {
  const d = getDb();
  const r = d.prepare("SELECT id, status, phone FROM BroadcastRecipient WHERE waMessageId = ?").get(waMessageId) as { id: string; status: string; phone: string } | undefined;
  if (!r) return;
  if (status === "failed") {
    d.prepare("UPDATE BroadcastRecipient SET status = 'failed', error = COALESCE(?, error) WHERE id = ?").run(why ?? null, r.id);
    if (code === 131050) setConsent(r.phone, "out", { source: "whatsapp" }); // they stopped offers from us inside WhatsApp
  } else if ((RANK[status] ?? -1) > (RANK[r.status] ?? 99)) {
    d.prepare("UPDATE BroadcastRecipient SET status = ?, readAt = CASE WHEN ? = 'read' THEN ? ELSE readAt END WHERE id = ?").run(status, status, new Date().toISOString(), r.id);
  }
}

/** Meta says with the first tick whether it charged for the message, and as what. Kept at the rate set at that moment. */
export function onCharge(waMessageId: string, p: { type?: string; billable?: boolean; category?: string }) {
  const d = getDb();
  const r = d.prepare("SELECT id, phone FROM BroadcastRecipient WHERE waMessageId = ? AND charged IS NULL").get(waMessageId) as { id: string; phone: string } | undefined;
  if (!r || !p.category) return;
  const charged = p.type ? p.type === "regular" : p.billable === true;
  d.prepare("UPDATE BroadcastRecipient SET category = ?, charged = ?, cost = ? WHERE id = ?").run(p.category, charged ? 1 : 0, costOf(r.phone, p.category, charged, waSettings().rates), r.id);
}

/**
 * The customer wrote back: count it as a reply to any broadcast they got in the last three days, and to the exact one
 * they answered (`replyTo`) however old it is. `button` is the template button they tapped.
 */
export function onReply(waId: string, replyTo?: string | null, button?: string | null) {
  const d = getDb(), now = new Date().toISOString();
  d.prepare("UPDATE BroadcastRecipient SET repliedAt = ? WHERE phone = ? AND repliedAt IS NULL AND sentAt > ? AND status != 'failed'")
    .run(now, waId, new Date(Date.now() - 3 * 864e5).toISOString());
  if (replyTo) d.prepare("UPDATE BroadcastRecipient SET repliedAt = COALESCE(repliedAt, ?), button = COALESCE(?, button) WHERE waMessageId = ? AND phone = ?").run(now, button ?? null, replyTo, waId);
}

/** They replied STOP: it counts against the last broadcast they got, and that message isn't a reply to anything. */
export function onOptOut(waId: string) {
  const d = getDb(), now = Date.now();
  d.prepare("UPDATE BroadcastRecipient SET repliedAt = NULL, button = NULL WHERE phone = ? AND repliedAt > ?").run(waId, new Date(now - 10_000).toISOString());
  d.prepare(`UPDATE BroadcastRecipient SET optedOutAt = ? WHERE id = (SELECT id FROM BroadcastRecipient WHERE phone = ? AND sentAt > ? AND status <> 'failed' ORDER BY sentAt DESC LIMIT 1)`)
    .run(new Date(now).toISOString(), waId, new Date(now - 7 * 864e5).toISOString());
}
