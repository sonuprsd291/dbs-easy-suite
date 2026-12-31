/**
 * Email and WhatsApp working together. The two apps don't know about each other; this is the one place that knows both:
 *  - a series that ends without an answer can carry on as a series in the other app (`handoff`)
 *  - a reply in one app stops the person's series in the other, where that series stops on reply
 * Saying no in one app is only about that app, but someone who said no is never passed on to the other.
 */
import db, { getDb, type PublicUser } from "@/lib/db";
import { userHasApp } from "@/lib/apps";
import { enabledModules } from "@/lib/licence";
import { edb, enrollments, sequences } from "@/lib/email-db";
import { emailRole } from "@/lib/email-api";
import { isOptedOut, optedInSet } from "@/lib/wa-consent";
import { waNumber } from "@/lib/broadcast";
import { waEnrollments, waSequences } from "@/lib/wa-sequences";
import { invoiceSettled } from "./triggers";
import { emailKey, phoneKey } from "./segments";
import type { Channel, Handoff } from "./handoff";

const other = (c: Channel): Channel => (c === "email" ? "whatsapp" : "email");
const bothOn = () => { const m = enabledModules() as string[]; return m.includes("email") && m.includes("whatsapp"); };
const mayUse = (u: PublicUser, c: Channel) => userHasApp(u, c) && (c === "whatsapp" || emailRole(u) === "manager");
const inApp = (c: Channel): { id: string; name: string; active: boolean }[] => (c === "email" ? sequences.all() : waSequences.all());

/** The other app's series this person may pick, or null when it isn't on or isn't theirs to use */
export const handoffChoices = (from: Channel, u: PublicUser) => (bothOn() && mayUse(u, other(from)) ? inApp(other(from)).map(({ id, name, active }) => ({ id, name, active })) : null);
/** Why this change can't be saved, or null */
export function handoffError(from: Channel, u: PublicUser, was: Handoff | null, is: Handoff | null): string | null {
  if (!is || is.id === was?.id) return null;
  if (!mayUse(u, other(from))) return `You don't have access to ${from === "email" ? "WhatsApp" : "Email"}`;
  return inApp(other(from)).some((s) => s.id === is.id) ? null : "Pick what it carries on with";
}

type Ended = { id: string; sequenceId: string; address: string; name: string | null; company: string | null; contactId: string | null; leadId: string | null; invoiceId: string | null; untilPaid: number; createdAt: string; seen: number; replied: number; refused: number };
const COLS = "e.id, e.sequenceId, e.name, e.contactId, e.leadId, e.invoiceId, e.untilPaid, e.createdAt";
/** People who reached the end `days` ago and haven't been looked at. A dead email address counts as the end too. */
const ENDED: Record<Channel, string> = {
  email: `SELECT ${COLS}, e.email AS address, NULL AS company, COALESCE(MAX(r.openedAt IS NOT NULL OR r.clickedAt IS NOT NULL), 0) AS seen, COALESCE(MAX(r.repliedAt IS NOT NULL), 0) AS replied, COALESCE(MAX(r.unsubscribedAt IS NOT NULL), 0) AS refused
    FROM EmailEnrollment e LEFT JOIN EmailRecipient r ON r.enrollmentId = e.id WHERE e.sequenceId = ? AND e.handedAt IS NULL AND (e.status = 'done' OR (e.status = 'stopped' AND e.reason = 'bounced')) AND e.updatedAt <= ? GROUP BY e.id LIMIT 200`,
  whatsapp: `SELECT ${COLS}, e.phone AS address, e.company, COALESCE(MAX(r.readAt IS NOT NULL), 0) AS seen, COALESCE(MAX(r.repliedAt IS NOT NULL), 0) AS replied, COALESCE(MAX(r.optedOutAt IS NOT NULL), 0) AS refused
    FROM WaEnrollment e LEFT JOIN BroadcastRecipient r ON r.enrollmentId = e.id WHERE e.sequenceId = ? AND e.handedAt IS NULL AND e.status = 'done' AND e.updatedAt <= ? GROUP BY e.id LIMIT 200`,
};
const TABLE: Record<Channel, string> = { email: "EmailEnrollment", whatsapp: "WaEnrollment" };

/** Their email and number, from the lead or contact they came from, else whoever has this address */
function reachable(from: Channel, e: Ended) {
  const lead = e.leadId ? db.lead.findById(e.leadId) : null, cid = e.contactId ?? lead?.contactId;
  const contact = (cid ? db.contact.findById(cid) : null) ?? db.contact.findMatch(from === "whatsapp" ? e.address : null, from === "email" ? e.address : null);
  return {
    email: from === "email" ? e.address : emailKey(lead?.email) ?? emailKey(contact?.email), phone: from === "whatsapp" ? e.address : waNumber(lead?.phone) ?? waNumber(contact?.phone),
    name: e.name ?? lead?.name ?? contact?.name ?? null, company: e.company ?? lead?.company ?? contact?.company ?? null, contactId: contact?.id ?? cid ?? null,
  };
}
/** Wrote to us in either app since this series began */
function wroteSince(p: { email: string | null; phone: string | null }, since: string): boolean {
  if (p.phone && getDb().prepare("SELECT 1 FROM Conversation c JOIN Message m ON m.conversationId = c.id WHERE c.waId = ? AND m.direction = 'inbound' AND m.createdAt > ? AND COALESCE(m.sentBy, '') <> 'held' LIMIT 1").get(p.phone, since)) return true;
  return !!p.email && !!edb().prepare("SELECT 1 FROM EmailThread WHERE peer = ? AND lastInboundAt > ? LIMIT 1").get(p.email, since);
}

/** Every minute: pass on the people whose series ended without an answer */
export function runJourneys(at = Date.now()) {
  if (!bothOn()) return;
  edb();
  for (const from of ["email", "whatsapp"] as const) {
    for (const s of from === "email" ? sequences.all() : waSequences.all()) {
      const h = s.handoff;
      if (!h || !s.active) continue;
      const people = getDb().prepare(ENDED[from]).all(s.id, new Date(at - h.days * 864e5).toISOString()) as Ended[];
      for (const e of people) {
        const passed = pass(from, h, e, e.untilPaid === 1 || s.trigger.type === "invoice_overdue");
        getDb().prepare(`UPDATE ${TABLE[from]} SET handedAt = ?, passed = ? WHERE id = ?`).run(new Date(at).toISOString(), passed ? 1 : 0, e.id);
      }
    }
  }
}
function pass(from: Channel, h: Handoff, e: Ended, untilPaid: boolean): boolean {
  if (e.replied || e.refused || (h.who === "unseen" && e.seen)) return false;
  if (untilPaid && e.invoiceId && invoiceSettled(e.invoiceId)) return false;
  const p = reachable(from, e);
  if (wroteSince(p, e.createdAt) || (from === "whatsapp" && isOptedOut(e.address))) return false;
  const who = { name: p.name, contactId: p.contactId, leadId: e.leadId, invoiceId: e.invoiceId, untilPaid };
  if (from === "email") {
    const to = waSequences.get(h.id);
    return !!to?.active && !!p.phone && (!to.optedInOnly || optedInSet().has(p.phone)) && waEnrollments.start(to, { ...who, phone: p.phone, company: p.company });
  }
  const to = sequences.get(h.id);
  return !!to?.active && !!p.email && !!enrollments.enroll(to, { ...who, email: p.email });
}

/** They replied in one app: stop what's still coming in the other */
export function repliedOn(channel: Channel, address: string) {
  const d = getDb(), key = channel === "email" ? emailKey(address) : phoneKey(address);
  if (!key) return;
  edb();
  const to = other(channel), field = channel === "email" ? "email" : "phone", keyOf = channel === "email" ? emailKey : phoneKey;
  const rows = d.prepare(`SELECT e.id, l.${field} AS a, c.${field} AS b, lc.${field} AS c FROM ${TABLE[to]} e JOIN ${to === "email" ? "EmailSequence" : "WaSequence"} s ON s.id = e.sequenceId
    LEFT JOIN Lead l ON l.id = e.leadId LEFT JOIN Contact c ON c.id = e.contactId LEFT JOIN Contact lc ON lc.id = l.contactId WHERE e.status = 'active' AND s.stopOnReply = 1`).all() as { id: string; a: string | null; b: string | null; c: string | null }[];
  for (const r of rows) if ([r.a, r.b, r.c].some((x) => keyOf(x) === key)) (to === "email" ? enrollments : waEnrollments).stop(r.id, channel === "email" ? "replied by email" : "replied on WhatsApp");
}
