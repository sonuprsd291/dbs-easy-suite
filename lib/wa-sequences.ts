/**
 * Automated WhatsApp messages: a series of approved templates that starts by itself, waits between messages, answers the
 * buttons people tap, and stops when they reply, opt out or pay. Each send is a BroadcastRecipient under the sequence's own
 * Broadcast row (app = 'sequence'), so ticks, replies, opt-outs, costs, results and segments work as they do for broadcasts.
 */
import { createId } from "@paralleldrive/cuid2";
import db, { getDb } from "@/lib/db";
import { getWAConfig } from "@/lib/config";
import { enabledModules } from "@/lib/licence";
import { fillFor, waNumber, type BroadcastTemplate } from "@/lib/broadcast";
import { sendTemplateOrText } from "@/lib/wa-templates";
import { isOptedOut, optedInSet } from "@/lib/wa-consent";
import { quietNow, waSettings } from "@/lib/wa-marketing-rules";
import { cleanHandoff, parseHandoff, startsFresh, type Handoff } from "@/lib/marketing/handoff";
import { invoiceSettled, invoiceValues, triggered, type EventType } from "@/lib/marketing/triggers";

export type WaTrigger = { type: "manual" | "opted_in" | "button" | EventType; value?: string | null };
export const WA_TRIGGERS: WaTrigger["type"][] = ["manual", "lead_created", "lead_stage", "contact_label", "invoice_sent", "invoice_overdue", "opted_in", "button"];
const UNITS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 } as const;
/** What a tap on one of the message's buttons does. `to` = the message (goto) or the other sequence (sequence) */
export type WaBranch = { text: string; do: "goto" | "stop" | "sequence"; to?: string };
/** `end`: nothing follows this message by itself. Used for messages only a button leads to. */
export type WaStep = { id: string; wait: number; unit: keyof typeof UNITS; template: BroadcastTemplate; buttons: WaBranch[]; end: boolean };
export type WaSequence = { id: string; name: string; note: string | null; trigger: WaTrigger; steps: WaStep[]; stopOnReply: boolean; optedInOnly: boolean; active: boolean; handoff: Handoff | null; watermark: string | null; createdAt: string };
export type WaEnrollment = {
  id: string; sequenceId: string; phone: string; name: string | null; company: string | null; contactId: string | null; leadId: string | null; invoiceId: string | null;
  step: number; stepId: string | null; nextAt: string | null; answering: number; status: "active" | "done" | "stopped"; reason: string | null; createdAt: string; updatedAt: string;
  /** `passed` = carried on by email; `untilPaid` = came from an overdue invoice's series, so stops once it's paid */
  handedAt: string | null; passed: number | null; untilPaid: number;
};

const now = () => new Date().toISOString();
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const waitOf = (s: WaStep) => s.wait * UNITS[s.unit];

type Row = Omit<WaSequence, "trigger" | "steps" | "stopOnReply" | "optedInOnly" | "active" | "handoff"> & { handoff: string | null; trigger: string; steps: string; stopOnReply: number; optedInOnly: number; active: number };
const SELECT = "SELECT s.*, b.name, b.note, b.createdAt FROM WaSequence s JOIN Broadcast b ON b.id = s.id";
const toSeq = (r: Row): WaSequence => ({ ...r, trigger: JSON.parse(r.trigger), steps: JSON.parse(r.steps), stopOnReply: !!r.stopOnReply, optedInOnly: !!r.optedInOnly, active: !!r.active, handoff: parseHandoff(r.handoff) });

export type SequenceInput = Pick<WaSequence, "name" | "trigger" | "steps" | "stopOnReply" | "optedInOnly" | "active" | "handoff">;
export const waSequences = {
  all: () => (getDb().prepare(`${SELECT} ORDER BY b.createdAt DESC`).all() as Row[]).map(toSeq),
  get: (id: string) => { const r = getDb().prepare(`${SELECT} WHERE s.id = ?`).get(id) as Row | undefined; return r ? toSeq(r) : null; },
  create(v: SequenceInput, userId: string): WaSequence {
    const d = getDb(), id = createId();
    d.transaction(() => {
      d.prepare("INSERT INTO Broadcast (id, name, template, audience, status, total, createdBy, createdAt, updatedAt, app) VALUES (?, ?, '{}', '{}', 'draft', 0, ?, ?, ?, 'sequence')").run(id, v.name, userId, now(), now());
      d.prepare("INSERT INTO WaSequence (id, trigger, steps, stopOnReply, optedInOnly, active, watermark, handoff) VALUES (?,?,?,?,?,?,?,?)")
        .run(id, JSON.stringify(v.trigger), JSON.stringify(v.steps), v.stopOnReply ? 1 : 0, v.optedInOnly ? 1 : 0, v.active ? 1 : 0, now(), v.handoff ? JSON.stringify(v.handoff) : null);
    })();
    return this.get(id)!;
  },
  update(cur: WaSequence, v: SequenceInput): WaSequence {
    // Switching on (or changing what starts it) only picks up events from now: no burst of old leads
    const d = getDb(), fresh = (!cur.active && v.active) || JSON.stringify(cur.trigger) !== JSON.stringify(v.trigger);
    d.transaction(() => {
      d.prepare("UPDATE Broadcast SET name = ?, note = CASE WHEN ? THEN NULL ELSE note END, updatedAt = ? WHERE id = ?").run(v.name, v.active ? 1 : 0, now(), cur.id);
      d.prepare("UPDATE WaSequence SET trigger = ?, steps = ?, stopOnReply = ?, optedInOnly = ?, active = ?, handoff = ?, watermark = CASE WHEN ? THEN ? ELSE watermark END WHERE id = ?")
        .run(JSON.stringify(v.trigger), JSON.stringify(v.steps), v.stopOnReply ? 1 : 0, v.optedInOnly ? 1 : 0, v.active ? 1 : 0, v.handoff ? JSON.stringify(v.handoff) : null, fresh ? 1 : 0, now(), cur.id);
      if (startsFresh(cur.handoff, v.handoff)) d.prepare("UPDATE WaEnrollment SET handedAt = ? WHERE sequenceId = ? AND handedAt IS NULL AND status <> 'active'").run(now(), cur.id);
    })();
    return this.get(cur.id)!;
  },
  /** Everyone's progress and the results go with it */
  remove: (id: string) => getDb().prepare("DELETE FROM Broadcast WHERE id = ? AND app = 'sequence'").run(id),
  people: (id: string) => getDb().prepare("SELECT COALESCE(SUM(status = 'active'), 0) AS active, COALESCE(SUM(status = 'done'), 0) AS done, COALESCE(SUM(status = 'stopped'), 0) AS stopped, COALESCE(SUM(status = 'stopped' AND reason = 'not sent'), 0) AS failed FROM WaEnrollment WHERE sequenceId = ?").get(id) as { active: number; done: number; stopped: number; failed: number },
  /** How each message did, by its id */
  steps: (id: string) => getDb().prepare(`SELECT stepId, SUM(status IN ('sent','delivered','read')) AS sent, SUM(status = 'read') AS read, SUM(repliedAt IS NOT NULL) AS replied, SUM(button IS NOT NULL) AS tapped, SUM(status = 'failed') AS failed
    FROM BroadcastRecipient WHERE broadcastId = ? GROUP BY stepId`).all(id) as { stepId: string; sent: number; read: number; replied: number; tapped: number; failed: number }[],
};

/** `live` = it is (or is being) switched on, so everything has to be filled in */
export function cleanWaSequence(b: Record<string, unknown>, id: string | null, cleanTemplate: (v: unknown) => { error: string } | { value: BroadcastTemplate }): { error: string } | { value: SequenceInput } {
  const name = str(b.name, 80), live = b.active === true;
  if (!name) return { error: "Give it a name" };
  const t = (b.trigger && typeof b.trigger === "object" ? b.trigger : {}) as Record<string, unknown>;
  const type = WA_TRIGGERS.find((x) => x === t.type);
  if (!type) return { error: "Pick what starts it" };
  const trigger: WaTrigger = { type, value: str(t.value, 120) || null };
  if (live && !trigger.value) {
    if (type === "lead_stage") return { error: "Pick the pipeline stage" };
    if (type === "contact_label") return { error: "Pick the contact label" };
    if (type === "button") return { error: "Type the button's words" };
  }
  const steps: WaStep[] = [], raw = (Array.isArray(b.steps) ? b.steps : []).slice(0, 20) as Record<string, unknown>[];
  for (const [i, s] of raw.entries()) {
    const tpl = cleanTemplate(s?.template);
    if ("error" in tpl) return { error: `Message ${i + 1}: ${tpl.error.toLowerCase()}` };
    if (live && !tpl.value.name) return { error: `Message ${i + 1}: pick an approved template` };
    if (live && tpl.value.params.some((p) => !p.trim())) return { error: `Message ${i + 1}: fill in every value` };
    const buttons = (Array.isArray(s.buttons) ? s.buttons : []).slice(0, 10).map((x) => (x ?? {}) as Record<string, unknown>)
      .map((x): WaBranch => ({ text: str(x.text, 40), do: x.do === "goto" || x.do === "sequence" ? x.do : "stop", ...(x.do === "goto" || x.do === "sequence" ? { to: str(x.to, 40) } : {}) })).filter((x) => x.text);
    steps.push({ id: str(s.id, 40) || createId(), wait: Math.max(0, Math.min(365, Math.round(Number(s.wait) || 0))), unit: s.unit === "minutes" || s.unit === "hours" ? s.unit : "days", template: tpl.value, buttons, end: s.end === true });
  }
  if (!steps.length) return { error: "Add at least one message" };
  if (new Set(steps.map((s) => s.id)).size < steps.length) return { error: "Two messages have the same id" };
  if (live) for (const [i, s] of steps.entries()) for (const x of s.buttons) {
    if (x.do === "goto" && !steps.some((y) => y.id === x.to)) return { error: `Message ${i + 1}: pick what “${x.text}” sends` };
    if (x.do === "sequence" && (x.to === id || !x.to || !waSequences.get(x.to))) return { error: `Message ${i + 1}: pick what “${x.text}” starts` };
  }
  return { value: { name, trigger, steps, stopOnReply: b.stopOnReply !== false, optedInOnly: b.optedInOnly === true, active: live, handoff: cleanHandoff(b.handoff) } };
}

// ---- People on it ----

type Who = { phone: string | null; name?: string | null; company?: string | null; contactId?: string | null; leadId?: string | null; invoiceId?: string | null; untilPaid?: boolean };
export const waEnrollments = {
  of: (sequenceId: string) => getDb().prepare("SELECT * FROM WaEnrollment WHERE sequenceId = ? ORDER BY status <> 'active', updatedAt DESC LIMIT 300").all(sequenceId) as WaEnrollment[],
  get: (id: string) => (getDb().prepare("SELECT * FROM WaEnrollment WHERE id = ?").get(id) as WaEnrollment | undefined) ?? null,
  /** Starts someone, unless they're on it now. The same lead or invoice starts it only once; `again` = someone chose to. */
  start(s: WaSequence, p: Who, again = false): boolean {
    const phone = waNumber(p.phone), first = s.steps[0], d = getDb();
    if (!phone || !first || isOptedOut(phone)) return false;
    if (d.prepare("SELECT 1 FROM WaEnrollment WHERE sequenceId = ? AND phone = ? AND (status = 'active' OR (? AND invoiceId IS ? AND leadId IS ?))").get(s.id, phone, again ? 0 : 1, p.invoiceId ?? null, p.leadId ?? null)) return false;
    d.prepare("INSERT INTO WaEnrollment (id, sequenceId, phone, name, company, contactId, leadId, invoiceId, step, stepId, nextAt, createdAt, updatedAt, untilPaid) VALUES (?,?,?,?,?,?,?,?,0,?,?,?,?,?)")
      .run(createId(), s.id, phone, p.name ?? null, p.company ?? null, p.contactId ?? null, p.leadId ?? null, p.invoiceId ?? null, first.id, new Date(Date.now() + waitOf(first)).toISOString(), now(), now(), p.untilPaid ? 1 : 0);
    return true;
  },
  stop: (id: string, reason: string) => getDb().prepare("UPDATE WaEnrollment SET status = 'stopped', reason = ?, nextAt = NULL, updatedAt = ? WHERE id = ? AND status = 'active'").run(reason, now(), id),
  /** Everyone whose message WhatsApp refused gets that message again */
  retry: (sequenceId: string) => getDb().prepare(`UPDATE WaEnrollment SET status = 'active', reason = NULL, nextAt = ?, updatedAt = ? WHERE sequenceId = ? AND status = 'stopped' AND reason = 'not sent'
    AND NOT EXISTS (SELECT 1 FROM WaEnrollment o WHERE o.sequenceId = WaEnrollment.sequenceId AND o.phone = WaEnrollment.phone AND o.status = 'active')`).run(now(), now(), sequenceId).changes,
};

// ---- Every minute ----

/** New events since each sequence was last looked at */
function startTriggered() {
  const d = getDb();
  for (const s of waSequences.all()) {
    if (!s.active) continue;
    const at = now(), since = s.watermark ?? at;
    try {
      const { people, next } = s.trigger.type === "opted_in"
        ? { people: d.prepare("SELECT w.waId AS phone, COALESCE(l.name, c.name) AS name, l.company, l.contactId, c.leadId FROM WaConsent w LEFT JOIN Conversation c ON c.waId = w.waId LEFT JOIN Lead l ON l.id = c.leadId WHERE w.status = 'in' AND w.at > ? AND w.at <= ?").all(since, at) as Who[], next: at }
        : triggered(s.trigger, since, at);
      const yes = s.optedInOnly && people.length ? optedInSet() : null;
      for (const p of people) if (!yes || yes.has(waNumber(p.phone) ?? "")) waEnrollments.start(s, p);
      d.prepare("UPDATE WaSequence SET watermark = ? WHERE id = ?").run(next, s.id);
    } catch (e) { console.warn("[wa-sequences] trigger", s.name, e instanceof Error ? e.message : e); }
  }
}

const GAP_MS = Number(process.env.BROADCAST_GAP_MS) || 300;
const FAILS = 5;

async function sendOne(e: WaEnrollment, s: WaSequence): Promise<void> {
  const d = getDb();
  // The message they're on, by its id: messages may have been added or removed before it since
  const found = s.steps.findIndex((x) => x.id === e.stepId), i = found >= 0 ? found : e.step, step = s.steps[i];
  if (!step) { d.prepare("UPDATE WaEnrollment SET status = 'done', nextAt = NULL, updatedAt = ? WHERE id = ?").run(now(), e.id); return; }
  if (isOptedOut(e.phone)) { waEnrollments.stop(e.id, "opted out"); return; }
  if (s.optedInOnly && !optedInSet().has(e.phone)) { waEnrollments.stop(e.id, "no opt-in"); return; }
  if (e.invoiceId && (e.untilPaid || s.trigger.type === "invoice_overdue") && invoiceSettled(e.invoiceId)) { waEnrollments.stop(e.id, "paid"); return; }

  // Moved on before sending: if the suite stops halfway, one message is missed rather than sent twice
  const next = step.end ? undefined : s.steps[i + 1], rid = createId();
  const mine = d.transaction(() => {
    const ok = d.prepare("UPDATE WaEnrollment SET step = ?, stepId = ?, nextAt = ?, answering = 0, status = ?, updatedAt = ? WHERE id = ? AND status = 'active' AND nextAt = ?")
      .run(next ? i + 1 : i, next?.id ?? step.id, next ? new Date(Date.now() + waitOf(next)).toISOString() : null, next ? "active" : "done", now(), e.id, e.nextAt).changes;
    if (ok) d.prepare("INSERT INTO BroadcastRecipient (id, broadcastId, enrollmentId, stepId, leadId, contactId, name, company, phone) VALUES (?,?,?,?,?,?,?,?,?)").run(rid, s.id, e.id, step.id, e.leadId, e.contactId, e.name, e.company, e.phone);
    return ok > 0;
  })();
  if (!mine) return;
  const lead = e.leadId ? db.lead.findById(e.leadId) : null, name = lead?.name ?? e.name ?? "";
  const who = { name: /\p{L}/u.test(name) ? name : "there", company: lead?.company ?? e.company, phone: e.phone };
  const extra = invoiceValues(e.invoiceId);
  const res = await sendTemplateOrText(e.phone, { ...step.template, params: step.template.params.map((p) => fillFor(p, who, extra)) }, e.leadId ?? undefined, "sequence")
    .catch((x: unknown) => ({ ok: false as const, error: x instanceof Error ? x.message : "Something went wrong" })); // one person's trouble doesn't hold up the rest
  d.prepare("UPDATE BroadcastRecipient SET status = ?, waMessageId = ?, error = ?, sentAt = ? WHERE id = ?").run(res.ok ? "sent" : "failed", res.ok ? res.waMessageId : null, res.ok ? null : res.error.slice(0, 300), now(), rid);
  if (res.ok) return;
  d.prepare("UPDATE WaEnrollment SET status = 'stopped', reason = 'not sent', step = ?, stepId = ?, nextAt = NULL, updatedAt = ? WHERE id = ? AND status <> 'stopped'").run(i, step.id, now(), e.id);
  // Several in a row WhatsApp wouldn't take: the template or the account, not the people. Switch it off and say so
  const last = d.prepare("SELECT status, waMessageId FROM BroadcastRecipient WHERE broadcastId = ? ORDER BY rowid DESC LIMIT ?").all(s.id, FAILS) as { status: string; waMessageId: string | null }[];
  if (last.length === FAILS && last.every((r) => r.status === "failed" && !r.waMessageId)) {
    s.active = false;
    d.prepare("UPDATE WaSequence SET active = 0 WHERE id = ?").run(s.id);
    d.prepare("UPDATE Broadcast SET note = ? WHERE id = ?").run(`Switched off after ${FAILS} messages in a row didn't go. WhatsApp said: ${res.error.slice(0, 200)}`, s.id);
  }
}

const g = globalThis as unknown as { __waSeq?: Promise<void> | null };
/** Start who's new, send what's due. One run at a time. */
export function runWaSequences(): Promise<void> {
  return (g.__waSeq ??= run().finally(() => { g.__waSeq = null; }));
}
async function run() {
  if (!enabledModules().includes("whatsapp")) return;
  startTriggered();
  const c = getWAConfig();
  if (!c.phoneNumberId || !c.accessToken) return; // they wait until it's connected again
  const d = getDb(), seqs = new Map<string, WaSequence>();
  // In quiet hours only answers go: they tapped a button just now
  const due = d.prepare("SELECT e.* FROM WaEnrollment e JOIN WaSequence s ON s.id = e.sequenceId WHERE s.active = 1 AND e.status = 'active' AND e.nextAt <= ? AND (e.answering = 1 OR ?) ORDER BY e.answering DESC, e.nextAt LIMIT 150");
  for (const e of due.all(now(), quietNow(waSettings()) ? 0 : 1) as WaEnrollment[]) {
    const s = seqs.get(e.sequenceId) ?? waSequences.get(e.sequenceId);
    if (!s) continue;
    seqs.set(e.sequenceId, s);
    if (!s.active) continue;
    await sendOne(e, s);
    await new Promise((ok) => setTimeout(ok, GAP_MS));
  }
}

// ---- They wrote back ----

/** Called for each message from a customer. `replyTo` = the message of ours they answered, `button` = the template button they tapped. */
export function sequenceReply(waId: string, replyTo?: string | null, button?: string | null) {
  const d = getDb(), at = now();
  const to = replyTo ? d.prepare("SELECT enrollmentId, stepId, button FROM BroadcastRecipient WHERE waMessageId = ? AND phone = ?").get(replyTo, waId) as { enrollmentId: string | null; stepId: string | null; button: string | null } | undefined : undefined;
  if (button && to?.enrollmentId) {
    const e = waEnrollments.get(to.enrollmentId), s = e && waSequences.get(e.sequenceId);
    const x = s?.steps.find((y) => y.id === to.stepId)?.buttons.find((y) => same(y.text, button));
    if (e && s && x) {
      if (to.button) return; // tapped already
      if (x.do === "stop") waEnrollments.stop(e.id, `tapped “${x.text}”`);
      else if (e.status === "stopped") return;
      else if (x.do === "goto") {
        const i = s.steps.findIndex((y) => y.id === x.to);
        if (i >= 0) d.prepare("UPDATE WaEnrollment SET status = 'active', reason = NULL, handedAt = NULL, step = ?, stepId = ?, nextAt = ?, answering = 1, updatedAt = ? WHERE id = ?").run(i, s.steps[i].id, at, at, e.id);
      } else {
        const other = x.to ? waSequences.get(x.to) : null;
        if (other) { waEnrollments.stop(e.id, `moved to ${other.name}`); waEnrollments.start(other, { ...e, untilPaid: !!e.untilPaid }, true); }
      }
      soon();
      return;
    }
  }
  d.prepare("UPDATE WaEnrollment SET status = 'stopped', reason = 'replied', nextAt = NULL, updatedAt = ? WHERE phone = ? AND status = 'active' AND sequenceId IN (SELECT id FROM WaSequence WHERE stopOnReply = 1)").run(at, waId);
  if (!button || to?.button) return;
  // A button in a broadcast (or one this sequence has no answer for) can start another sequence
  const from = to ? d.prepare("SELECT name, company, contactId, leadId FROM BroadcastRecipient WHERE waMessageId = ?").get(replyTo) as Omit<Who, "phone"> : {};
  for (const s of waSequences.all()) if (s.active && s.trigger.type === "button" && same(s.trigger.value ?? "", button) && (!s.optedInOnly || optedInSet().has(waId))) waEnrollments.start(s, { ...from, phone: waId }, true);
  soon();
}
/** Answer a tap now instead of at the next minute */
const soon = () => { void runWaSequences().catch((e) => console.warn("[wa-sequences]", e)); };
