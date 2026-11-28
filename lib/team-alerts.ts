/**
 * WhatsApp alerts to your own team, on their personal phones (Team → phone number):
 *   - "New lead assigned to you": when a lead is given to someone.
 *   - "Customer waiting": a customer's WhatsApp message has had no reply for a few minutes.
 * Both use an approved WhatsApp template chosen in Core settings → WhatsApp, with the lead's name as {{1}}.
 * Alerts go straight to WhatsApp and are not stored as chats in the inbox.
 */
import db, { getDb } from "@/lib/db";
import { getSetting } from "@/lib/config";
import { waNumber, waPost } from "@/lib/whatsapp";
import { fitParams } from "@/lib/wa-templates";
import { notify } from "@/lib/notifications";
import { getBranch } from "@/lib/branches";

let ready = false;
function d() {
  const g = getDb();
  if (!ready) { g.exec("CREATE TABLE IF NOT EXISTS TeamAlert (key TEXT PRIMARY KEY, at TEXT NOT NULL)"); ready = true; }
  return g;
}
/** True the first time a key is seen (so each alert goes once). */
const once = (key: string) => d().prepare("INSERT OR IGNORE INTO TeamAlert (key, at) VALUES (?, ?)").run(key, new Date().toISOString()).changes > 0;

export function teamAlertConfig() {
  return {
    assign: getSetting("wa.alert.assign", "") || "",
    assignLang: getSetting("wa.alert.assign.lang", "") || "en",
    waitingOn: getSetting("wa.alert.waiting.on", "") === "1",
    waiting: getSetting("wa.alert.waiting", "") || "",
    waitingLang: getSetting("wa.alert.waiting.lang", "") || "en",
    waitingMin: Math.min(120, Math.max(2, Number(getSetting("wa.alert.waiting.min", "")) || 5)),
  };
}

async function sendTemplate(userId: string, name: string, language: string, params: string[]) {
  const phone = db.user.findById(userId)?.phone;
  if (!phone || waNumber(phone).length < 10) return;
  const values = await fitParams(name, language, params);
  const r = await waPost({ to: waNumber(phone), type: "template", template: { name, language: { code: language }, ...(values.length ? { components: [{ type: "body", parameters: values.map((text) => ({ type: "text", text: text.slice(0, 60) || "-" })) }] } : {}) } });
  if (!r.ok) console.warn("[team-alerts]", name, r.error);
}

/** Called by notify() for lead notifications: alert the lead's owner on WhatsApp, once per lead. */
export async function alertAssigned(leadId: string, recipients: string[]) {
  const cfg = teamAlertConfig();
  if (!cfg.assign) return;
  const lead = db.lead.findById(leadId);
  if (!lead?.assignedTo || !recipients.includes(lead.assignedTo)) return;
  if (!once(`assign:${lead.id}:${lead.assignedTo}`)) return;
  await sendTemplate(lead.assignedTo, cfg.assign, cfg.assignLang, [lead.name]);
}

/** The assignment alert to several people (a lead that belongs to a whole branch), once per lead per person. */
export async function alertUsers(userIds: string[], leadId: string) {
  const cfg = teamAlertConfig();
  if (!cfg.assign) return;
  const lead = db.lead.findById(leadId);
  if (!lead) return;
  for (const u of userIds) if (once(`assign:${lead.id}:${u}`)) await sendTemplate(u, cfg.assign, cfg.assignLang, [lead.name]);
}

/** Every minute: customers whose last WhatsApp message (2 minutes to 1 hour old) has no reply yet. */
export async function runWaitingAlerts() {
  const cfg = teamAlertConfig();
  if (!cfg.waitingOn) return;
  const now = Date.now();
  const rows = db.query<{ id: string; conversationId: string; createdAt: string; leadId: string | null }>(
    `SELECT m.id, m.conversationId, m.createdAt, c.leadId FROM Message m JOIN Conversation c ON c.id = m.conversationId
     WHERE m.direction = 'inbound' AND m.createdAt BETWEEN ? AND ?
       AND m.createdAt = (SELECT MAX(createdAt) FROM Message WHERE conversationId = m.conversationId)
     ORDER BY m.createdAt DESC LIMIT 50`,
    new Date(now - 3600e3).toISOString(), new Date(now - cfg.waitingMin * 60e3).toISOString());
  for (const r of rows) {
    if (!r.leadId || !once(`wait:${r.id}`)) continue;
    const lead = db.lead.findById(r.leadId);
    if (!lead) continue;
    const to = lead.assignedTo ? [lead.assignedTo] : getBranch(lead.branchId)?.members.length ? getBranch(lead.branchId)!.members : db.user.findAll().filter((u) => u.active && u.role === "admin").map((u) => u.id);
    void notify(to, { kind: "message", title: `${lead.name} is waiting for a reply`, body: `No reply for ${cfg.waitingMin}+ minutes on WhatsApp`, url: "/crm/inbox", group: `wait:${r.conversationId}` });
    if (cfg.waiting) for (const u of to) await sendTemplate(u, cfg.waiting, cfg.waitingLang, [lead.name, String(cfg.waitingMin)]);
  }
}
