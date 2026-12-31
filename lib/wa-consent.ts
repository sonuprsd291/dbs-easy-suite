/**
 * Who said yes or no to WhatsApp offers, how and when. Shared by the CRM (STOP / START replies, the chat's menu) and the
 * WhatsApp app. `Conversation.optedOut` stays in step for people who have a chat; this also covers people who don't.
 */
import { createId } from "@paralleldrive/cuid2";
import db, { getDb } from "./db";

export type ConsentStatus = "in" | "out";
/** reply = START/STOP, chat = set by the team in a chat, team = set in the WhatsApp app, import = pasted list, whatsapp = WhatsApp's own Stop button */
export type ConsentSource = "reply" | "chat" | "team" | "import" | "whatsapp";
export type Consent = { waId: string; name: string | null; leadId: string | null; status: ConsentStatus; source: ConsentSource | null; note: string | null; at: string | null; by: string | null };

/** `waId` is the number as WhatsApp has it: digits with the country code. */
export function setConsent(waId: string, status: ConsentStatus, o: { source: ConsentSource; note?: string | null; userId?: string | null }) {
  const d = getDb(), at = new Date().toISOString();
  d.transaction(() => {
    const conv = db.conversation.findByWaId(waId);
    if (conv) db.conversation.setOptedOut(conv.id, status === "out");
    if (!/^\d{8,15}$/.test(waId)) return; // an Instagram or Messenger chat
    // Whatever is still on its way to them stops, the STOP itself having first counted as a reply
    if (status === "out") d.prepare("UPDATE WaEnrollment SET status = 'stopped', reason = 'opted out', nextAt = NULL, updatedAt = ? WHERE phone = ? AND (status = 'active' OR (reason = 'replied' AND updatedAt > ?))").run(at, waId, new Date(Date.now() - 10_000).toISOString());
    const v = [waId, status, o.source, o.note?.slice(0, 200) || null, o.userId ?? null, at];
    d.prepare("INSERT INTO WaConsent (waId, status, source, note, userId, at) VALUES (?,?,?,?,?,?) ON CONFLICT(waId) DO UPDATE SET status = excluded.status, source = excluded.source, note = excluded.note, userId = excluded.userId, at = excluded.at").run(...v);
    d.prepare("INSERT INTO WaConsentLog (id, waId, status, source, note, userId, at) VALUES (?,?,?,?,?,?,?)").run(createId(), ...v);
  })();
}

const OUT = "SELECT waId FROM Conversation WHERE optedOut = 1 UNION SELECT waId FROM WaConsent WHERE status = 'out'";
const ids = (sql: string) => new Set((getDb().prepare(sql).all() as { waId: string }[]).map((r) => r.waId));
export const optedOutSet = () => ids(OUT);
export const optedInSet = () => ids("SELECT waId FROM WaConsent WHERE status = 'in'");
export const isOptedOut = (waId: string) => !!getDb().prepare(`SELECT 1 FROM (${OUT}) WHERE waId = ?`).get(waId);

/** The record, newest first. People who replied STOP before records were kept have no date. */
export function listConsent(status: ConsentStatus, q = "", limit = 200): { rows: Consent[]; total: number } {
  const d = getDb();
  const from = status === "in" ? "SELECT waId FROM WaConsent WHERE status = 'in'" : OUT;
  const digits = q.replace(/\D/g, ""), like = `%${q.trim().toLowerCase().replace(/[%_\\]/g, "\\$&")}%`;
  const where = q.trim() ? `WHERE lower(COALESCE(l.name, c.name, '')) LIKE @like ESCAPE '\\'${digits.length >= 3 ? " OR x.waId LIKE '%' || @digits || '%'" : ""}` : "";
  const args = q.trim() ? { like, ...(digits.length >= 3 ? { digits } : {}) } : {};
  const joins = `FROM (${from}) x LEFT JOIN WaConsent w ON w.waId = x.waId LEFT JOIN Conversation c ON c.waId = x.waId LEFT JOIN Lead l ON l.id = c.leadId LEFT JOIN User u ON u.id = w.userId ${where}`;
  return {
    total: (d.prepare(`SELECT COUNT(*) AS n ${joins}`).get(args) as { n: number }).n,
    rows: d.prepare(`SELECT x.waId, COALESCE(l.name, c.name) AS name, c.leadId, '${status}' AS status, w.source, w.note, w.at, u.name AS by ${joins} ORDER BY w.at IS NULL, w.at DESC LIMIT @limit`).all({ ...args, limit }) as Consent[],
  };
}
export const consentCounts = () => ({ in: optedInSet().size, out: optedOutSet().size });
