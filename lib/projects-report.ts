/**
 * DBS Easy Projects: month-end client report. What was finished in a month, what's under way and
 * what's coming next, for one project or for every project of one client (a Contact).
 *
 * Built from what Projects already records: a task's completedAt, its stage and due date, and time
 * logs. Tasks marked "hide from client report" (clientHidden) are left out, with their time.
 * A short note (highlights / next steps) can be saved per project or client per month.
 */
import db from "@/lib/db";
import { getResults, type ResultRow } from "@/lib/projects-agency";
import { dayKey, getServices, getStages, listProjects, listTasks, projectsDb, type Project, type Service, type TaskRow, type Viewer } from "@/lib/projects-db";

export type ReportScope = { kind: "project"; id: string } | { kind: "client"; id: string };
export const scopeKey = (s: ReportScope) => `${s.kind === "project" ? "p" : "c"}:${s.id}`;
export const isMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
/** The month to report on (team time), as yyyy-mm: this month from the 25th (month-end), otherwise last month. */
export function lastMonth(): string {
  const [y, m, day] = dayKey().split("-").map(Number);
  if (day >= 25) return `${y}-${String(m).padStart(2, "0")}`;
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}
const nextMonthOf = (month: string) => { const [y, m] = month.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };

export type DoneItem = { title: string; count: number; dates: string[]; checklist: string[]; service: string | null };
export type OpenItem = { title: string; stage: string; dueDate: string | null; service: string | null };
export type ProjectReport = {
  id: string; name: string; color: string; status: Project["status"]; billingType: Project["billingType"];
  done: DoneItem[]; doneCount: number; inProgress: OpenItem[]; upcoming: OpenItem[];
  minutes: number; timeByTask: { title: string; minutes: number }[]; hiddenCount: number;
};
export type Report = {
  month: string; nextMonth: string; projects: ProjectReport[]; doneCount: number; minutes: number; hiddenCount: number; note: string;
  /** The business's services (empty = not used) and the month's typed-in results per service */
  services: Service[]; results: Record<string, ResultRow[]>;
};

/** One project's part of the report, or null when nothing happened and nothing is planned. */
function projectReport(p: Project, month: string, keepEmpty: boolean): ProjectReport | null {
  const stages = getStages(), first = stages[0]?.id, doneIds = new Set(stages.filter((s) => s.done).map((s) => s.id));
  const stageName = (id: string) => stages.find((s) => s.id === id)?.name ?? id;
  const next = nextMonthOf(month), monthEnd = `${month}-31`;
  const all = listTasks({ projectId: p.id });
  const shown = all.filter((t) => !t.clientHidden);
  const services = new Set(getServices().map((s) => s.id));
  const known = (s: string | null) => (s && services.has(s) ? s : null);
  const finishedIn = (t: TaskRow) => doneIds.has(t.stage) && !!t.completedAt && dayKey(Date.parse(t.completedAt)).slice(0, 7) === month;

  // Done: repeating work (same title) is shown once with how many times and on which days
  const groups = new Map<string, DoneItem>();
  for (const t of shown.filter(finishedIn).sort((a, b) => (a.completedAt ?? "").localeCompare(b.completedAt ?? ""))) {
    const svc = known(t.service);
    const key = `${svc ?? ""}|${t.title.trim().toLowerCase()}`;
    const g = groups.get(key) ?? { title: t.title, count: 0, dates: [], checklist: [], service: svc };
    const day = dayKey(Date.parse(t.completedAt!));
    g.count++; if (!g.dates.includes(day)) g.dates.push(day);
    for (const c of t.checklist) if (c.done && !g.checklist.includes(c.text)) g.checklist.push(c.text);
    groups.set(key, g);
  }
  const done = [...groups.values()];
  const open = shown.filter((t) => !doneIds.has(t.stage));
  const byDue = (a: TaskRow, b: TaskRow) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.position - b.position;
  const item = (t: TaskRow): OpenItem => ({ title: t.title, stage: stageName(t.stage), dueDate: t.dueDate, service: known(t.service) });
  // Under way: started (past the first column), or due by the end of the report month
  const inProgress = open.filter((t) => t.stage !== first || (!!t.dueDate && t.dueDate <= monthEnd)).sort(byDue);
  const upcoming = open.filter((t) => !inProgress.includes(t) && !!t.dueDate && t.dueDate.slice(0, 7) === next).sort(byDue);

  // Time in the month, without time on hidden tasks
  // (hidden is read from the task itself, wherever it is now, so time left behind by a moved task stays hidden)
  const logs = projectsDb().prepare(`SELECT m.taskId, m.minutes, k.title, k.clientHidden AS hidden FROM ProjectTime m LEFT JOIN ProjectTask k ON k.id = m.taskId
    WHERE m.projectId = ? AND substr(m.date, 1, 7) = ?`).all(p.id, month) as { taskId: string | null; minutes: number; title: string | null; hidden: number | null }[];
  const byTask = new Map<string, number>();
  let minutes = 0;
  for (const l of logs) {
    if (l.hidden) continue;
    minutes += l.minutes;
    const title = l.title ?? "Other work";
    byTask.set(title, (byTask.get(title) ?? 0) + l.minutes);
  }
  const hiddenCount = all.filter((t) => t.clientHidden && (finishedIn(t) || !doneIds.has(t.stage))).length;
  if (!keepEmpty && !done.length && !inProgress.length && !upcoming.length && !minutes) return null;
  return {
    id: p.id, name: p.name, color: p.color, status: p.status, billingType: p.billingType,
    done, doneCount: done.reduce((s, g) => s + g.count, 0), inProgress: inProgress.map(item), upcoming: upcoming.map(item),
    minutes, timeByTask: [...byTask].map(([title, m]) => ({ title, minutes: m })).sort((a, b) => b.minutes - a.minutes), hiddenCount,
  };
}

/** The report for a project, or for all of a client's projects this person can see. */
export function buildReport(scope: ReportScope, month: string, projects: Project[]): Report {
  const parts = projects.map((p) => projectReport(p, month, scope.kind === "project")).filter((x): x is ProjectReport => !!x);
  return {
    month, nextMonth: nextMonthOf(month), projects: parts,
    doneCount: parts.reduce((s, p) => s + p.doneCount, 0), minutes: parts.reduce((s, p) => s + p.minutes, 0), hiddenCount: parts.reduce((s, p) => s + p.hiddenCount, 0),
    note: getNote(scope, month), services: getServices(), results: getResults(scopeKey(scope), month),
  };
}

/** A client's projects this person can see (internal projects left out). */
export const clientProjects = (u: Viewer, contactId: string) => listProjects(u, { status: "all", contactId }).filter((p) => p.billingType !== "none");

/** Clients (Contacts) that have projects this person can see, for the report picker. */
export function reportClients(u: Viewer): { id: string; name: string; projects: number }[] {
  const counts = new Map<string, number>();
  for (const p of listProjects(u, { status: "all" })) if (p.contactId && p.billingType !== "none") counts.set(p.contactId, (counts.get(p.contactId) ?? 0) + 1);
  return [...counts].map(([id, n]) => { const c = db.contact.findById(id); return c ? { id, name: c.company || c.name, projects: n } : null; })
    .filter((x): x is { id: string; name: string; projects: number } => !!x).sort((a, b) => a.name.localeCompare(b.name));
}

export function getNote(scope: ReportScope, month: string): string {
  return (projectsDb().prepare("SELECT body FROM ProjectReportNote WHERE scope = ? AND month = ?").get(scopeKey(scope), month) as { body: string } | undefined)?.body ?? "";
}
export function saveNote(scope: ReportScope, month: string, body: string, userId: string) {
  const g = projectsDb();
  if (!body.trim()) g.prepare("DELETE FROM ProjectReportNote WHERE scope = ? AND month = ?").run(scopeKey(scope), month);
  else g.prepare(`INSERT INTO ProjectReportNote (scope, month, body, updatedBy, updatedAt) VALUES (?,?,?,?,?)
    ON CONFLICT(scope, month) DO UPDATE SET body = excluded.body, updatedBy = excluded.updatedBy, updatedAt = excluded.updatedAt`).run(scopeKey(scope), month, body.trim(), userId, new Date().toISOString());
}
