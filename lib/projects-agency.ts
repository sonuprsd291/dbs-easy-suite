/**
 * DBS Easy Projects for service businesses (agencies): services, starter templates per service, the retainer
 * grid (client × service for a month), team workload, and month-end results per service on client reports.
 *
 * All of it is off until the business adds services (Project settings → Services): with no services, nothing here shows.
 */
import db from "@/lib/db";
import {
  dayKey, getServices, getStages, listProjects, listTemplates, projectsDb, saveTemplate, seesAllProjects,
  type Project, type Service, type TemplateTask, type Viewer,
} from "@/lib/projects-db";

/** The one-click list for a digital-marketing agency. */
export const AGENCY_SERVICES: Service[] = [
  { id: "website", name: "Website" }, { id: "google-ads", name: "Google Ads" }, { id: "meta-ads", name: "Meta Ads" }, { id: "seo", name: "SEO" },
];

/** Starter templates, one per service: the usual recurring work. Due days count from the project's start. */
const STARTERS: { service: string; name: string; billingType: "retainer" | "fixed"; tasks: Omit<TemplateTask, "service">[] }[] = [
  { service: "website", name: "Website care (monthly)", billingType: "retainer", tasks: [
    { title: "Plugin, theme and security updates", dueInDays: 7, repeat: "monthly", checklist: ["Backup first", "Update", "Check the site after"] },
    { title: "Uptime, speed and forms check", dueInDays: 7, repeat: "weekly", checklist: ["Pages load", "Contact form sends", "Mobile speed score"] },
    { title: "Content updates from the client", dueInDays: 14, repeat: "monthly" },
    { title: "Monthly backup download", dueInDays: 28, repeat: "monthly" },
  ] },
  { service: "google-ads", name: "Google Ads management", billingType: "retainer", tasks: [
    { title: "Search terms review and negative keywords", dueInDays: 7, repeat: "weekly" },
    { title: "Bids and budget check", dueInDays: 7, repeat: "weekly" },
    { title: "New ad copy test", dueInDays: 14, repeat: "monthly" },
    { title: "Conversion tracking check", dueInDays: 10, repeat: "monthly", checklist: ["Calls", "Forms", "WhatsApp clicks"] },
    { title: "Google Ads monthly report", dueInDays: 30, repeat: "monthly", priority: "high" },
  ] },
  { service: "meta-ads", name: "Meta Ads management", billingType: "retainer", tasks: [
    { title: "New ad creatives", dueInDays: 7, repeat: "weekly", checklist: ["Images / videos", "Captions", "Client approval"] },
    { title: "Audience and budget optimisation", dueInDays: 7, repeat: "weekly" },
    { title: "Lead form and Pixel / Conversions API check", dueInDays: 10, repeat: "monthly" },
    { title: "Meta Ads monthly report", dueInDays: 30, repeat: "monthly", priority: "high" },
  ] },
  { service: "seo", name: "SEO monthly", billingType: "retainer", tasks: [
    { title: "Keyword rankings check", dueInDays: 7, repeat: "weekly" },
    { title: "On-page optimisation (2 pages)", dueInDays: 14, repeat: "monthly", checklist: ["Titles and meta", "Headings", "Internal links"] },
    { title: "Blog post", dueInDays: 14, repeat: "monthly" },
    { title: "Backlinks and local citations", dueInDays: 21, repeat: "monthly" },
    { title: "Technical SEO check", dueInDays: 21, repeat: "monthly", checklist: ["Search Console errors", "Sitemap", "Page speed"] },
    { title: "SEO monthly report", dueInDays: 30, repeat: "monthly", priority: "high" },
  ] },
];

/** Adds a starter template for each of the business's services that has one (skips names that already exist). */
export function addStarterTemplates(): string[] {
  const have = new Set(listTemplates().map((t) => t.name.toLowerCase()));
  const services = new Set(getServices().map((s) => s.id));
  const added: string[] = [];
  for (const s of STARTERS) {
    if (!services.has(s.service) || have.has(s.name.toLowerCase())) continue;
    saveTemplate({ name: s.name, billingType: s.billingType, tasks: s.tasks.map((t) => ({ ...t, service: s.service })) });
    added.push(s.name);
  }
  return added;
}

// ── Retainer grid: client × service, for a month ────────────────────────────

export type Cell = { total: number; done: number; overdue: number; open: number; /** where this work is (the first project with it) */ projectId: string };
export type GridRow = { key: string; client: string; projects: { id: string; name: string }[]; cells: Record<string, Cell> };

const clientKey = (p: Project) => (p.contactId ? `c:${p.contactId}` : p.clientName ? `n:${p.clientName.toLowerCase()}` : `p:${p.id}`);
const clientLabel = (p: Project) => (p.contactId ? (() => { const c = db.contact.findById(p.contactId!); return c ? c.company || c.name : p.clientName; })() : p.clientName) || p.name;

/**
 * For each client (open client projects this person can see) and each service: the month's tasks — due in the month
 * or finished in it — how many are done, open, and overdue. "other" collects tasks with no service.
 */
export function retainerGrid(u: Viewer, month: string): { services: Service[]; rows: GridRow[]; other: boolean } {
  const services = getServices();
  const projects = listProjects(u, { status: "open" }).filter((p) => p.billingType !== "none");
  if (!projects.length) return { services, rows: [], other: false };
  const done = getStages().filter((s) => s.done).map((s) => s.id);
  const t = dayKey();
  const ids = projects.map((p) => p.id);
  const rows = projectsDb().prepare(`SELECT projectId, service, stage, dueDate, completedAt FROM ProjectTask
    WHERE projectId IN (${ids.map(() => "?").join(",")}) AND (substr(dueDate, 1, 7) = ? OR completedAt >= ? OR (dueDate < ? AND completedAt IS NULL))`)
    .all(...ids, month, new Date(Date.parse(`${month}-01T00:00:00Z`) - 864e5).toISOString(), `${month}-01`) as { projectId: string; service: string | null; stage: string; dueDate: string | null; completedAt: string | null }[];
  const known = new Set(services.map((s) => s.id));
  const byProject = new Map(projects.map((p) => [p.id, p]));
  const grid = new Map<string, GridRow>();
  let other = false;
  for (const p of projects) {
    const k = clientKey(p);
    const row = grid.get(k) ?? { key: k, client: clientLabel(p), projects: [], cells: {} };
    row.projects.push({ id: p.id, name: p.name });
    grid.set(k, row);
  }
  for (const r of rows) {
    const p = byProject.get(r.projectId)!;
    const isDone = done.includes(r.stage);
    // Finished in another month, or still open from before this month and not due in it: only counts as overdue carry-over
    const inMonth = (r.dueDate ?? "").slice(0, 7) === month || (isDone && r.completedAt && dayKey(Date.parse(r.completedAt)).slice(0, 7) === month);
    const carried = !isDone && !!r.dueDate && r.dueDate < `${month}-01`;
    if (!inMonth && !carried) continue;
    const svc = r.service && known.has(r.service) ? r.service : "other";
    if (svc === "other") other = true;
    const row = grid.get(clientKey(p))!;
    const c = row.cells[svc] ?? (row.cells[svc] = { total: 0, done: 0, overdue: 0, open: 0, projectId: p.id });
    c.total++;
    if (isDone) c.done++;
    else { c.open++; if (r.dueDate && r.dueDate < t) c.overdue++; }
  }
  return { services, rows: [...grid.values()].sort((a, b) => a.client.localeCompare(b.client)), other };
}

// ── Team workload ───────────────────────────────────────────────────────────

export type Load = { id: string; name: string; open: number; overdue: number; dueWeek: number; doneMonth: number; minutesMonth: number; overdueTasks: { id: string; title: string; projectId: string | null; dueDate: string }[] };

/** Per teammate: open, overdue and due-this-week tasks, done this month, hours this month. Managers see everyone; others themselves. */
export function workload(u: Viewer): Load[] {
  const g = projectsDb();
  const done = getStages().filter((s) => s.done).map((s) => s.id), ph = done.map(() => "?").join(",") || "''";
  const t = dayKey(), week = dayKey(Date.now() + 7 * 864e5), month = t.slice(0, 7);
  const team = db.user.findAll().filter((x) => x.active && (seesAllProjects(u) || x.id === u.id));
  const open = g.prepare(`SELECT k.id, k.title, k.projectId, k.assigneeId, k.dueDate FROM ProjectTask k LEFT JOIN Project p ON p.id = k.projectId
    WHERE k.assigneeId IS NOT NULL AND k.stage NOT IN (${ph}) AND (p.id IS NULL OR p.status NOT IN ('completed','cancelled'))`).all(...done) as { id: string; title: string; projectId: string | null; assigneeId: string; dueDate: string | null }[];
  const doneRows = g.prepare(`SELECT assigneeId, completedAt FROM ProjectTask WHERE assigneeId IS NOT NULL AND completedAt IS NOT NULL AND completedAt >= ?`)
    .all(new Date(Date.parse(`${month}-01T00:00:00Z`) - 864e5).toISOString()) as { assigneeId: string; completedAt: string }[];
  const mins = g.prepare(`SELECT userId, COALESCE(SUM(minutes),0) AS m FROM ProjectTime WHERE substr(date, 1, 7) = ? GROUP BY userId`).all(month) as { userId: string; m: number }[];
  const out = team.map((m) => {
    const mine = open.filter((k) => k.assigneeId === m.id);
    const late = mine.filter((k) => k.dueDate && k.dueDate < t).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
    return {
      id: m.id, name: m.name, open: mine.length, overdue: late.length,
      dueWeek: mine.filter((k) => k.dueDate && k.dueDate >= t && k.dueDate <= week).length,
      doneMonth: doneRows.filter((r) => r.assigneeId === m.id && dayKey(Date.parse(r.completedAt)).slice(0, 7) === month).length,
      minutesMonth: mins.find((x) => x.userId === m.id)?.m ?? 0,
      overdueTasks: late.slice(0, 5).map((k) => ({ id: k.id, title: k.title, projectId: k.projectId, dueDate: k.dueDate! })),
    };
  });
  // People with work first, busiest first
  return out.filter((x) => x.open || x.doneMonth || x.minutesMonth || x.id === u.id).sort((a, b) => b.overdue - a.overdue || b.open - a.open || a.name.localeCompare(b.name));
}

// ── Month-end results per service (typed in by the team, shown on client reports) ──

export type ResultRow = { label: string; value: string };
export function getResults(scope: string, month: string): Record<string, ResultRow[]> {
  const rows = projectsDb().prepare("SELECT service, rows FROM ProjectReportResult WHERE scope = ? AND month = ?").all(scope, month) as { service: string; rows: string }[];
  const out: Record<string, ResultRow[]> = {};
  for (const r of rows) { try { out[r.service] = JSON.parse(r.rows); } catch { /* skip */ } }
  return out;
}
/** Replace one service's results for the month (empty rows remove it). */
export function saveResults(scope: string, month: string, service: string, rows: ResultRow[], userId: string) {
  const g = projectsDb();
  const clean = rows.map((r) => ({ label: String(r.label ?? "").trim().slice(0, 60), value: String(r.value ?? "").trim().slice(0, 60) })).filter((r) => r.label && r.value).slice(0, 12);
  if (!clean.length) g.prepare("DELETE FROM ProjectReportResult WHERE scope = ? AND month = ? AND service = ?").run(scope, month, service);
  else g.prepare(`INSERT INTO ProjectReportResult (scope, month, service, rows, updatedBy, updatedAt) VALUES (?,?,?,?,?,?)
    ON CONFLICT(scope, month, service) DO UPDATE SET rows = excluded.rows, updatedBy = excluded.updatedBy, updatedAt = excluded.updatedAt`)
    .run(scope, month, service, JSON.stringify(clean), userId, new Date().toISOString());
}

