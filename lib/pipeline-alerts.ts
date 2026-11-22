import db, { getDb } from "@/lib/db";
import { dayKey, gameTz } from "@/lib/game";
import { pushToUsers } from "@/lib/notifications";
import { OPEN_LEAD_HEALTH, openLeadHealthParams, PIPELINE_HEALTH_HISTORY, readPipelineHistory } from "@/lib/pipeline-health";

const ALERT_STATE = "pipeline.health.alerted";
const DAY_MS = 86_400_000;

type LeadHealth = {
  id: string;
  name: string;
  nextFollowUpAt: string | null;
  idleSince: number | null;
  untouched: number;
  overdue: number;
  idle: number;
};
type AlertState = Record<string, [string | null, number | null]>;

function saveDailyCounts(leads: LeadHealth[], now: number) {
  const tz = gameTz();
  const today = dayKey(now, tz);
  const cutoff = dayKey(now - 91 * DAY_MS, tz);
  const raw = db.settings.get(PIPELINE_HEALTH_HISTORY);
  const history = Object.fromEntries(Object.entries(readPipelineHistory()).filter(([day]) => day >= cutoff));
  history[today] = leads.reduce((totals, lead) => ({
    overdue: totals.overdue + lead.overdue,
    idle: totals.idle + lead.idle,
    untouched: totals.untouched + lead.untouched,
  }), { overdue: 0, idle: 0, untouched: 0 });
  const next = JSON.stringify(history);
  if (next !== raw) db.settings.set(PIPELINE_HEALTH_HISTORY, next);
}

function collectAlert(now: number) {
  const leads = db.query<LeadHealth>(`
    ${OPEN_LEAD_HEALTH}
    SELECT id, name, nextFollowUpAt, idleSince, untouched, overdue, idle
    FROM lead_health ORDER BY id
  `, ...openLeadHealthParams(now));
  saveDailyCounts(leads, now);

  const recipients = db.user.findAll().filter((user) => user.active && user.role === "admin").map((user) => user.id);
  if (!recipients.length) return null;
  const raw = db.settings.get(ALERT_STATE);
  const previous = JSON.parse(raw ?? "{}") as AlertState;
  const next: AlertState = Object.create(null);
  let overdue = 0;
  let idle = 0;
  const affected: LeadHealth[] = [];
  for (const lead of leads) {
    if (!lead.overdue && !lead.idle) continue;
    const dueAt = lead.overdue ? lead.nextFollowUpAt : null;
    const idleSince = lead.idle ? lead.idleSince : null;
    next[lead.id] = [dueAt, idleSince];
    const newOverdue = dueAt !== null && previous[lead.id]?.[0] !== dueAt;
    const newIdle = idleSince !== null && previous[lead.id]?.[1] !== idleSince;
    if (newOverdue) overdue++;
    if (newIdle) idle++;
    if (newOverdue || newIdle) affected.push(lead);
  }

  const saved = JSON.stringify(next);
  if (saved !== raw) db.settings.set(ALERT_STATE, saved);
  if (!affected.length) return null;

  const counts = [
    overdue ? `${overdue} overdue follow-up${overdue === 1 ? "" : "s"}` : "",
    idle ? `${idle} idle lead${idle === 1 ? "" : "s"}` : "",
  ].filter(Boolean).join(" · ");
  const names = affected.slice(0, 3).map((lead) => lead.name.slice(0, 45)).join(", ");
  const message = {
    kind: "task",
    title: "Pipeline needs attention",
    body: `${counts} · ${names}${affected.length > 3 ? ` +${affected.length - 3} more` : ""}`,
    url: affected.length === 1 ? `/crm/leads/${affected[0].id}` : "/crm/team-performance",
  };
  for (const userId of recipients) db.notification.add(userId, message);
  return { recipients, message };
}

/** Commit alert history and bell notifications together. Push delivery follows the commit. */
export async function alertAdminsAboutPipeline(now = Date.now()) {
  const alert = getDb().transaction(() => collectAlert(now)).immediate();
  if (alert) await pushToUsers(alert.recipients, alert.message);
}
