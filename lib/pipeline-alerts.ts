import db, { getDb, toPublicUser } from "@/lib/db";
import { userHasApp } from "@/lib/apps";
import { dayKey, gameTz } from "@/lib/game";
import { pushToUsers } from "@/lib/notifications";
import { OPEN_LEAD_HEALTH, openLeadHealthParams, PIPELINE_HEALTH_HISTORY, readPipelineHistory } from "@/lib/pipeline-health";

const ALERT_STATE = "pipeline.health.alerted";
const DAY_MS = 86_400_000;

type LeadHealth = {
  id: string;
  name: string;
  owner: string | null;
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
    SELECT id, name, owner, nextFollowUpAt, idleSince, untouched, overdue, idle
    FROM lead_health ORDER BY id
  `, ...openLeadHealthParams(now));
  saveDailyCounts(leads, now);

  const active = db.user.findAll().filter((user) => user.active);
  const admins = active.filter((user) => user.role === "admin").map((user) => user.id);
  // Owners who can open the CRM (someone without CRM access can't act on the alert)
  const activeIds = new Set(active.filter((user) => userHasApp(toPublicUser(user), "crm")).map((user) => user.id));
  const raw = db.settings.get(ALERT_STATE);
  const previous = JSON.parse(raw ?? "{}") as AlertState;
  const next: AlertState = Object.create(null);
  // Each new problem counted once: [lead, new overdue?, new idle?]
  const affected: { lead: LeadHealth; overdue: boolean; idle: boolean }[] = [];
  for (const lead of leads) {
    if (!lead.overdue && !lead.idle) continue;
    const dueAt = lead.overdue ? lead.nextFollowUpAt : null;
    const idleSince = lead.idle ? lead.idleSince : null;
    next[lead.id] = [dueAt, idleSince];
    const newOverdue = dueAt !== null && previous[lead.id]?.[0] !== dueAt;
    const newIdle = idleSince !== null && previous[lead.id]?.[1] !== idleSince;
    if (newOverdue || newIdle) affected.push({ lead, overdue: newOverdue, idle: newIdle });
  }

  const saved = JSON.stringify(next);
  if (saved !== raw) db.settings.set(ALERT_STATE, saved);
  if (!affected.length) return null;

  const digest = (items: typeof affected, url: string, title: string) => {
    const overdue = items.filter((x) => x.overdue).length;
    const idle = items.filter((x) => x.idle).length;
    const counts = [
      overdue ? `${overdue} overdue follow-up${overdue === 1 ? "" : "s"}` : "",
      idle ? `${idle} idle lead${idle === 1 ? "" : "s"}` : "",
    ].filter(Boolean).join(" · ");
    const names = items.slice(0, 3).map((x) => x.lead.name.slice(0, 45)).join(", ");
    return {
      kind: "task", title,
      body: `${counts} · ${names}${items.length > 3 ? ` +${items.length - 3} more` : ""}`,
      url: items.length === 1 ? `/crm/leads/${items[0].lead.id}` : url,
    };
  };

  const sends: { to: string[]; message: ReturnType<typeof digest> }[] = [];
  // Admins: the whole pipeline
  if (admins.length) sends.push({ to: admins, message: digest(affected, "/crm/team-performance", "Pipeline needs attention") });
  // Each lead owner: just their own leads (admins already got the full list)
  const byOwner = new Map<string, typeof affected>();
  for (const x of affected) {
    const owner = x.lead.owner;
    if (!owner || !activeIds.has(owner) || admins.includes(owner)) continue;
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), x]);
  }
  for (const [owner, items] of byOwner) sends.push({ to: [owner], message: digest(items, "/crm/today", "Your leads need attention") });

  for (const s of sends) for (const userId of s.to) db.notification.add(userId, s.message);
  return sends.length ? sends : null;
}

/**
 * Overdue follow-ups and idle leads: admins get the whole pipeline, each owner gets their own leads.
 * Alert history and bell notifications are committed together; push delivery follows the commit.
 */
export async function alertAdminsAboutPipeline(now = Date.now()) {
  const sends = getDb().transaction(() => collectAlert(now)).immediate();
  for (const s of sends ?? []) await pushToUsers(s.to, s.message);
}
