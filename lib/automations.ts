/**
 * Rule-based automations: "when X happens, do Y".
 *
 * A background tick (instrumentation.ts) looks for new events for every enabled automation
 * and runs its actions. Each (automation, event) is claimed in AutomationLog first, so an
 * event is handled exactly once even across restarts. Automations only react to events that
 * happen after they were switched on, so enabling one never floods old leads.
 */
import db, { getDb, type Automation, type AutomationLogRow, type AutomationTrigger, type FullLead, type Task } from "./db";
import { ASSIGN_SOURCES, nextRoundRobin } from "./assign";
import { escapeHtml, isMailConfigured, sendMail } from "./mailer";
import { leadAudience, notify } from "./notifications";
import { fireStageConversions } from "./conversions";
import { sendWhatsAppText } from "./whatsapp";
import { cleanConditions, leadMatches, type Cond } from "./automation-fields";

export const TRIGGERS: AutomationTrigger[] = ["new_lead", "stage_changed", "lead_idle", "task_overdue", "lead_replied", "followup_due", "lead_unassigned", "no_response"];
export const ACTION_TYPES = ["assign", "move_stage", "create_task", "send_email", "send_whatsapp", "notify", "add_note"] as const;
type Obj = Record<string, unknown>;

// ── validation (used by the API) ─────────────────────────────────────────────

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function cleanAutomation(body: Obj): { error: string } | { name: string; trigger: AutomationTrigger; config: Obj; actions: Obj[] } {
  const name = str(body.name, 80);
  if (!name) return { error: "Give the automation a name" };
  const trigger = body.trigger as AutomationTrigger;
  if (!TRIGGERS.includes(trigger)) return { error: "Choose when it should run" };

  const raw = (body.config && typeof body.config === "object" ? body.config : {}) as Obj;
  const stageOk = (id: string) => !!db.stage.findById(id);
  const source = str(raw.source, 20);
  if (source && !(ASSIGN_SOURCES as readonly string[]).includes(source)) return { error: "Unknown lead source" };
  let config: Obj = {};
  if (trigger === "new_lead") config = { source };
  if (trigger === "stage_changed") {
    const stageId = str(raw.stageId, 60);
    if (stageId && !stageOk(stageId)) return { error: "That stage doesn't exist" };
    config = { stageId, source };
  }
  if (trigger === "lead_idle") {
    const days = Math.round(Number(raw.days));
    if (!Number.isFinite(days) || days < 1 || days > 365) return { error: "Idle days must be between 1 and 365" };
    const stageIds = (Array.isArray(raw.stageIds) ? raw.stageIds : []).map((s) => str(s, 60)).filter(stageOk);
    config = { days, stageIds, source };
  }

  if (trigger === "lead_unassigned" || trigger === "no_response") {
    const minutes = Math.round(Number(raw.minutes));
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 60 * 24 * 30) return { error: "Minutes must be between 1 and 43200" };
    config = { minutes, source };
  }
  if (trigger === "lead_replied" || trigger === "followup_due") config = { source };
  if (trigger !== "task_overdue") {
    const conditions = cleanConditions(raw.conditions);
    if (!conditions) return { error: "Check the “Only when” filters: choose a field and fill in a value" };
    config = { ...config, conditions };
  }

  const rawActions = Array.isArray(body.actions) ? (body.actions as Obj[]) : [];
  if (rawActions.length < 1) return { error: "Add at least one action" };
  if (rawActions.length > 8) return { error: "Up to 8 actions per automation" };
  const userOk = (id: string) => !!db.user.findById(id)?.active;
  const actions: Obj[] = [];
  for (const a of rawActions) {
    const type = a?.type as (typeof ACTION_TYPES)[number];
    if (!ACTION_TYPES.includes(type)) return { error: "Unknown action" };
    if (type === "assign") {
      const mode = a.mode === "user" ? "user" : "round_robin";
      const userId = str(a.userId, 60);
      if (mode === "user" && !userOk(userId)) return { error: "Choose who to assign to" };
      const userIds = (Array.isArray(a.userIds) ? a.userIds : []).map((s) => str(s, 60)).filter(userOk);
      actions.push({ type, mode, userId, userIds, onlyIfUnassigned: a.onlyIfUnassigned !== false });
    } else if (type === "move_stage") {
      const stageId = str(a.stageId, 60);
      if (!stageOk(stageId)) return { error: "Choose a stage to move to" };
      actions.push({ type, stageId });
    } else if (type === "create_task") {
      const title = str(a.title, 200);
      if (!title) return { error: "Give the task a title" };
      const dueInDays = Math.max(0, Math.min(365, Math.round(Number(a.dueInDays) || 0)));
      const who = str(a.assignee, 60) || "owner";
      if (!["owner", "anyone"].includes(who) && !userOk(who)) return { error: "Choose who the task is for" };
      actions.push({ type, title, dueInDays, assignee: who });
    } else if (type === "send_email") {
      const subject = str(a.subject, 200), text = str(a.body, 5000);
      if (!subject || !text) return { error: "Email needs a subject and a message" };
      actions.push({ type, subject, body: text });
    } else if (type === "send_whatsapp") {
      const tpl = str(a.templateName, 120);
      if (tpl) {
        if (!/^[a-z0-9_]+$/.test(tpl)) return { error: "Template name must be the exact approved name (lowercase letters, numbers, underscores)" };
        const params = (Array.isArray(a.params) ? a.params : []).slice(0, 10).map((x: unknown) => str(x, 300));
        actions.push({ type, templateName: tpl, language: str(a.language, 10) || "en", params, text: "" });
      } else {
        const text = str(a.text, 1000);
        if (!text) return { error: "Write the WhatsApp message, or enter the approved template name" };
        actions.push({ type, text });
      }
    } else if (type === "notify") {
      const to = str(a.to, 60) || "owner";
      if (!["owner", "all"].includes(to) && !userOk(to)) return { error: "Choose who to notify" };
      const message = str(a.message, 500);
      if (!message) return { error: "Write the notification message" };
      actions.push({ type, to, title: str(a.title, 100) || "Automation", message });
    } else {
      const text = str(a.text, 1000);
      if (!text) return { error: "Write the note" };
      actions.push({ type, text });
    }
  }
  return { name, trigger, config, actions };
}

// ── finding events ───────────────────────────────────────────────────────────

type Event = { key: string; leadId: string | null; taskId?: string };
const BATCH = 25;
/** SQL condition that drops events this automation already handled (bound parameter: automation id).
 *  Without it the same oldest BATCH events fill every check and newer ones are never reached. */
const notLogged = (keyExpr: string) =>
  `NOT EXISTS (SELECT 1 FROM AutomationLog g WHERE g.automationId = ? AND g.eventKey = ${keyExpr})`;

function findEvents(a: Automation): Event[] {
  const cfg = a.config as { source?: string; stageId?: string; days?: number; stageIds?: string[]; minutes?: number };
  const source = cfg.source ?? "";
  if (a.trigger === "new_lead") {
    return db.query<{ id: string }>(
      `SELECT id FROM Lead WHERE datetime(createdAt) > datetime(?) AND (? = '' OR source = ?) AND ${notLogged("'new:' || Lead.id")} ORDER BY createdAt LIMIT ${BATCH}`,
      a.since, source, source, a.id
    ).map((r) => ({ key: `new:${r.id}`, leadId: r.id }));
  }
  if (a.trigger === "stage_changed") {
    const stageId = cfg.stageId ?? "";
    return db.query<{ id: string; stageChangedAt: string }>(
      `SELECT id, stageChangedAt FROM Lead WHERE stageChangedAt IS NOT NULL AND datetime(stageChangedAt) > datetime(?)
         AND (? = '' OR stageId = ?) AND (? = '' OR source = ?)
         AND ${notLogged("'stage:' || Lead.id || ':' || Lead.stageChangedAt")} ORDER BY stageChangedAt LIMIT ${BATCH}`,
      a.since, stageId, stageId, source, source, a.id
    ).map((r) => ({ key: `stage:${r.id}:${r.stageChangedAt}`, leadId: r.id }));
  }
  if (a.trigger === "lead_idle") {
    const days = Math.max(1, Number(cfg.days) || 3);
    const stages = (cfg.stageIds ?? []).filter(Boolean);
    const stageSql = stages.length ? `AND l.stageId IN (${stages.map(() => "?").join(",")})` : "";
    return db.query<{ id: string; last: string }>(
      `SELECT id, last FROM (
         SELECT l.id AS id,
           MAX(datetime(l.createdAt), datetime(l.updatedAt), COALESCE(datetime(l.stageChangedAt), '0'),
               COALESCE((SELECT MAX(datetime(n.createdAt)) FROM LeadNote n WHERE n.leadId = l.id AND n.kind != 'system'), '0')) AS last
         FROM Lead l JOIN Stage s ON s.id = l.stageId
         WHERE s.type IN ('open', 'qualified') ${stageSql} AND (? = '' OR l.source = ?)
       ) WHERE datetime(last, '+' || ? || ' days') <= datetime('now') AND datetime(last, '+' || ? || ' days') > datetime(?)
         AND ${notLogged("'idle:' || id || ':' || last")}
       LIMIT ${BATCH}`,
      ...stages, source, source, days, days, a.since, a.id
    ).map((r) => ({ key: `idle:${r.id}:${r.last}`, leadId: r.id }));
  }
  if (a.trigger === "lead_replied") {
    return db.query<{ id: string; leadId: string }>(
      `SELECT m.id AS id, c.leadId AS leadId FROM Message m JOIN Conversation c ON c.id = m.conversationId JOIN Lead l ON l.id = c.leadId
         WHERE m.direction = 'inbound' AND datetime(m.createdAt) > datetime(?) AND (? = '' OR l.source = ?)
         AND ${notLogged("'reply:' || m.id")} ORDER BY m.createdAt LIMIT ${BATCH}`,
      a.since, source, source, a.id
    ).map((r) => ({ key: `reply:${r.id}`, leadId: r.leadId }));
  }
  if (a.trigger === "followup_due") {
    return db.query<{ id: string; at: string }>(
      `SELECT id, nextFollowUpAt AS at FROM Lead WHERE nextFollowUpAt IS NOT NULL AND datetime(nextFollowUpAt) <= datetime('now')
         AND datetime(nextFollowUpAt) > datetime(?) AND (? = '' OR source = ?)
         AND ${notLogged("'followup:' || Lead.id || ':' || Lead.nextFollowUpAt")} ORDER BY nextFollowUpAt LIMIT ${BATCH}`,
      a.since, source, source, a.id
    ).map((r) => ({ key: `followup:${r.id}:${r.at}`, leadId: r.id }));
  }
  if (a.trigger === "lead_unassigned" || a.trigger === "no_response") {
    const minutes = Math.max(1, Number(cfg.minutes) || 10);
    const cond = a.trigger === "lead_unassigned" ? "l.assignedTo IS NULL" : "l.firstResponseAt IS NULL AND s.type IN ('open', 'qualified')";
    return db.query<{ id: string }>(
      `SELECT l.id AS id FROM Lead l JOIN Stage s ON s.id = l.stageId
         WHERE ${cond} AND datetime(l.createdAt) > datetime(?) AND datetime(l.createdAt, '+' || ? || ' minutes') <= datetime('now')
         AND (? = '' OR l.source = ?)
         AND ${notLogged(`'${a.trigger}:' || l.id`)} ORDER BY l.createdAt LIMIT ${BATCH}`,
      a.since, minutes, source, source, a.id
    ).map((r) => ({ key: `${a.trigger}:${r.id}`, leadId: r.id }));
  }
  // task_overdue: due date has passed (date-only), still open, became overdue after the automation was enabled
  return db.query<{ id: string; leadId: string | null }>(
    `SELECT id, leadId FROM Task WHERE done = 0 AND dueAt IS NOT NULL AND date(dueAt) < date('now')
       AND datetime(date(dueAt, '+1 day')) > datetime(?)
       AND ${notLogged("'task:' || Task.id")} LIMIT ${BATCH}`,
    a.since, a.id
  ).map((r) => ({ key: `task:${r.id}`, leadId: r.leadId, taskId: r.id }));
}

// ── running actions ──────────────────────────────────────────────────────────

type Step = { ok: boolean | "skip"; msg: string };

function render(tpl: string, lead: FullLead | null, task: Task | null): string {
  const owner = lead?.assignedTo ? db.user.findById(lead.assignedTo)?.name ?? "" : "";
  const vars: Record<string, string> = {
    name: lead?.name ?? "", company: lead?.company ?? "", phone: lead?.phone ?? "", email: lead?.email ?? "",
    source: lead?.source ?? "", owner, stage: lead ? db.stage.findById(lead.stageId)?.name ?? "" : "",
    value: lead ? String(lead.value ?? 0) : "", task: task?.title ?? "",
  };
  return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? "");
}

/** Older logs only store a summary. Retry only when it identifies a template file failure before dispatch. */
function retryTemplate(log: AutomationLogRow, rule: Automation | null) {
  if (!rule || !log.leadId || log.status !== "failed" || (log.retryStatus && log.retryStatus !== "failed")) return null;
  if (Date.parse(rule.updatedAt) > Date.parse(log.createdAt)) return null;
  const sends = rule.actions.filter((action) => action.type === "send_whatsapp");
  if (sends.length !== 1) return null;
  const action = sends[0];
  if (typeof action.templateName !== "string" || !/^[a-z0-9_]+$/.test(action.templateName)) return null;
  const name = action.templateName;
  const language = String(action.language || "en");
  const parts = log.message?.split(" · ") ?? [];
  const label = `${name} (${language})`;
  const missingHeader = ["document", "image", "video"].some((kind) =>
    parts.includes(`WhatsApp failed: This template has a ${kind} header. Upload its file in Settings → WhatsApp templates first.`)
    || parts.includes(`WhatsApp failed: The ${kind === "document" ? "PDF" : kind} for ${label} is missing or unreadable. Upload it in Core settings → WhatsApp → WhatsApp templates.`)
  );
  if (!missingHeader) return null;
  const params = Array.isArray(action.params) ? action.params.map(String) : [];
  const task = log.eventKey.startsWith("task:") ? db.task.findById(log.eventKey.slice(5)) : null;
  if (!task && params.some((param) => /\{\{\s*task\s*\}\}/.test(param))) return null;
  return { name, language, params, task };
}

export function recentAutomationActivity() {
  const rules = new Map(db.automation.list().map((rule) => [rule.id, rule]));
  return db.automation.logs(60).map(({ eventKey, hasPhone, ...log }) => ({
    ...log,
    retryTemplate: hasPhone ? retryTemplate({ ...log, eventKey }, rules.get(log.automationId) ?? null)?.name ?? null : null,
  }));
}

export async function retryAutomationWhatsApp(logId: string, expectedTemplate: string) {
  const claim = getDb().transaction(() => {
    const log = db.automation.findLog(logId);
    if (!log) return null;
    const template = retryTemplate(log, db.automation.findById(log.automationId));
    const lead = log.leadId ? db.lead.findById(log.leadId) : null;
    if (!template || template.name !== expectedTemplate || !lead?.phone || (lead as { isDemo?: number }).isDemo) return null;
    if (!db.automation.startRetry(logId)) return null;
    const { task, ...send } = template;
    return { lead, phone: lead.phone, template: { ...send, params: send.params.map((param) => render(param, lead, task)) } };
  }).immediate();
  if (!claim) return { attempted: false as const };

  const { lead, phone, template } = claim;
  try {
    const result = await sendWhatsAppText(phone, `[Template ${template.name}] ${template.params.join(" | ")}`, template, lead.id, "auto");
    if (result.ok) {
      db.automation.finishRetry(logId, "sent", "WhatsApp retry sent");
      return { attempted: true as const, ok: true as const };
    }
    db.automation.finishRetry(logId, result.beforeMessageRequest ? "failed" : "uncertain", `WhatsApp retry failed: ${result.error}`);
    return { attempted: true as const, ok: false as const, error: result.error };
  } catch {
    const error = "Could not confirm the retry result. Check the WhatsApp chat before sending again.";
    db.automation.finishRetry(logId, "uncertain", error);
    return { attempted: true as const, ok: false as const, error };
  }
}

async function runAction(a: Obj, auto: Automation, lead: FullLead | null, task: Task | null): Promise<Step> {
  const t = a.type as string;
  const tag = `automation “${auto.name}”`;
  try {
    if (t === "assign") {
      if (!lead) return { ok: "skip", msg: "Assign skipped (no lead)" };
      if (a.onlyIfUnassigned !== false && lead.assignedTo) return { ok: "skip", msg: "Assign skipped (already has an owner)" };
      const to = a.mode === "user" ? String(a.userId) : nextRoundRobin((a.userIds as string[]) ?? [], `assignstate.auto.${auto.id}`);
      const u = to ? db.user.findById(to) : null;
      if (!u || !u.active) return { ok: false, msg: "Assign failed (no available teammate)" };
      db.lead.update(lead.id, { assignedTo: u.id });
      db.leadNote.add(lead.id, null, `Assigned to ${u.name} (${tag})`, "system");
      await notify([u.id], { kind: "assigned", title: "Lead assigned to you", body: `${lead.name}${lead.company ? ` · ${lead.company}` : ""}`, url: `/crm/leads/${lead.id}` });
      return { ok: true, msg: `Assigned to ${u.name}` };
    }
    if (t === "move_stage") {
      if (!lead) return { ok: "skip", msg: "Move skipped (no lead)" };
      const st = db.stage.findById(String(a.stageId));
      if (!st) return { ok: false, msg: "Move failed (stage was deleted)" };
      if (lead.stageId === st.id) return { ok: "skip", msg: `Already in ${st.name}` };
      const from = db.stage.findById(lead.stageId)?.name ?? lead.stageId;
      const updated = db.lead.update(lead.id, { stageId: st.id });
      db.leadNote.add(lead.id, null, `Moved from ${from} to ${st.name} (${tag})`, "system");
      fireStageConversions(updated).catch((e) => console.warn("[conversions]", e));
      return { ok: true, msg: `Moved to ${st.name}` };
    }
    if (t === "create_task") {
      const due = new Date(Date.now() + (Number(a.dueInDays) || 0) * 864e5).toISOString().slice(0, 10);
      const who = a.assignee === "owner" ? lead?.assignedTo ?? null : a.assignee === "anyone" ? null : String(a.assignee);
      db.task.create({ leadId: lead?.id ?? task?.leadId ?? null, title: render(String(a.title), lead, task), dueAt: due, assigneeId: who, createdBy: null });
      return { ok: true, msg: "Task created" };
    }
    if (t === "send_email") {
      if (!lead?.email) return { ok: "skip", msg: "Email skipped (lead has no email)" };
      if (!isMailConfigured()) return { ok: false, msg: "Email failed (SMTP isn't set up)" };
      const subject = render(String(a.subject), lead, task), text = render(String(a.body), lead, task);
      await sendMail({
        to: lead.email, subject, text,
        html: `<div style="font-family:system-ui,sans-serif;font-size:14px;line-height:1.5;white-space:pre-wrap">${escapeHtml(text)}</div>`,
      });
      db.leadNote.add(lead.id, null, `Email sent: “${subject}” (${tag})`, "system");
      return { ok: true, msg: "Email sent" };
    }
    if (t === "send_whatsapp") {
      if (!lead?.phone) return { ok: "skip", msg: "WhatsApp skipped (lead has no phone)" };
      const params = Array.isArray(a.params) ? (a.params as unknown[]).map((x) => render(String(x), lead, task)) : [];
      const r = a.templateName
        ? await sendWhatsAppText(lead.phone, `[Template ${a.templateName}] ${params.join(" | ")}`, { name: String(a.templateName), language: String(a.language || "en"), params }, lead.id, "auto")
        : await sendWhatsAppText(lead.phone, render(String(a.text), lead, task), undefined, lead.id, "auto");
      if (!r.ok) return { ok: false, msg: `WhatsApp failed: ${r.error}` };
      db.leadNote.add(lead.id, null, `WhatsApp message sent (${tag})`, "system");
      return { ok: true, msg: "WhatsApp sent" };
    }
    if (t === "notify") {
      const to: string[] | "all" = a.to === "all" ? "all" : a.to === "owner" ? (lead?.assignedTo ?? task?.assigneeId) ? [String(lead?.assignedTo ?? task?.assigneeId)] : leadAudience({}) : [String(a.to)];
      await notify(to, {
        kind: "task", title: render(String(a.title), lead, task), body: render(String(a.message), lead, task),
        url: lead ? `/crm/leads/${lead.id}` : "/crm/tasks",
      });
      return { ok: true, msg: "Notified" };
    }
    if (t === "add_note") {
      if (!lead) return { ok: "skip", msg: "Note skipped (no lead)" };
      db.leadNote.add(lead.id, null, `${render(String(a.text), lead, task)} (${tag})`, "system");
      return { ok: true, msg: "Note added" };
    }
  } catch (e) {
    return { ok: false, msg: `${t.replace("_", " ")} failed: ${e instanceof Error ? e.message : "error"}` };
  }
  return { ok: "skip", msg: "Unknown action" };
}

const ACTION_TIMEOUT_MS = Number(process.env.AUTOMATION_ACTION_TIMEOUT_MS) || 60_000;

/** A hung send (WhatsApp, email…) must not block every other automation: give up and mark the step failed. */
function withTimeout(p: Promise<Step>, ms: number, label: unknown): Promise<Step> {
  let t: ReturnType<typeof setTimeout>;
  const timeout = new Promise<Step>((resolve) => {
    t = setTimeout(() => resolve({ ok: false, msg: `${String(label)}: timed out after ${Math.round(ms / 1000)}s` }), ms);
  });
  return Promise.race([p.catch((e): Step => ({ ok: false, msg: `${String(label)}: ${String(e)}` })), timeout]).finally(() => clearTimeout(t));
}

async function execute(auto: Automation, ev: Event) {
  const logId = db.automation.claim(auto.id, ev.key, ev.leadId);
  if (!logId) return; // already handled
  // "Only when…" filters: events that don't match are remembered but not logged as runs
  const conds = ((auto.config as { conditions?: Cond[] }).conditions ?? []);
  if (conds.length) {
    const target = ev.leadId ? db.lead.findById(ev.leadId) : null;
    if (!target || !leadMatches(target as unknown as Record<string, unknown>, conds)) { db.automation.noMatch(logId); return; }
  }
  // Loop guard: automations that move leads between stages must not ping-pong forever
  if (ev.leadId && db.automation.recentRunsForLead(ev.leadId, new Date(Date.now() - 10 * 60e3).toISOString()) > 8) {
    db.automation.finish(logId, auto.id, "skipped", "Skipped: too many automation runs on this lead in 10 minutes");
    return;
  }
  let lead = ev.leadId ? db.lead.findById(ev.leadId) : null;
  const task = ev.taskId ? db.task.findById(ev.taskId) : null;
  if (ev.leadId && !lead) { db.automation.finish(logId, auto.id, "skipped", "Lead no longer exists"); return; }
  // Sample leads never trigger emails, WhatsApp messages or notifications
  if ((lead as { isDemo?: number } | null)?.isDemo) { db.automation.finish(logId, auto.id, "skipped", "Skipped: sample lead"); return; }

  const steps: Step[] = [];
  for (const a of auto.actions) {
    steps.push(await withTimeout(runAction(a, auto, lead, task), ACTION_TIMEOUT_MS, a.type));
    if (lead) lead = db.lead.findById(lead.id) ?? lead; // later steps see earlier changes
  }
  const failed = steps.some((s) => s.ok === false);
  const none = steps.every((s) => s.ok === "skip");
  db.automation.finish(logId, auto.id, failed ? "failed" : none ? "skipped" : "ok", steps.map((s) => s.msg).join(" · "));
}

let running = false;
let lastPrune = 0;
/** One pass over every enabled automation. Safe to call repeatedly. */
export async function runAutomations() {
  if (running) return;
  running = true;
  try {
    for (const a of db.automation.list()) {
      if (!a.enabled) continue;
      for (const ev of findEvents(a)) await execute(a, ev);
    }
    if (Date.now() - lastPrune > 864e5) { lastPrune = Date.now(); db.automation.prune(); }
  } finally {
    running = false;
  }
}
