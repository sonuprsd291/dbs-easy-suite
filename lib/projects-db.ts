/**
 * DBS Easy Projects: clients' projects, their tasks, comments and time.
 *
 * Own tables, created on first use. A project's client is a Contact (shared with the CRM and
 * Invoicing). Projects hold no money: billing happens in Invoicing (a one-time project is
 * invoiced on completion; retainers bill through Invoicing). Task stages are the business's own
 * (Settings key projects.stages); every stage has a `done` flag so progress and "overdue" know
 * what finished means. Every change is written to ProjectActivity for the history and feeds.
 */
import { createId } from "@paralleldrive/cuid2";
import db, { getDb } from "@/lib/db";

/** Project type: fixed = one-time job, retainer = ongoing monthly work, none = internal. (Column name kept from v1.) */
export type BillingType = "retainer" | "fixed" | "none";
export type ProjectStatus = "planning" | "active" | "on_hold" | "completed" | "cancelled";
export type Priority = "low" | "normal" | "high" | "urgent";
import { stepRepeat, type Repeat } from "@/lib/task-repeat";
export type { Repeat };

export const PROJECT_STATUSES: ProjectStatus[] = ["planning", "active", "on_hold", "completed", "cancelled"];
export const BILLING_TYPES: BillingType[] = ["fixed", "retainer", "none"];
export const PRIORITIES: Priority[] = ["low", "normal", "high", "urgent"];

export interface Stage { id: string; name: string; done: boolean }
export const DEFAULT_STAGES: Stage[] = [
  { id: "todo", name: "To do", done: false },
  { id: "doing", name: "In progress", done: false },
  { id: "review", name: "Review", done: false },
  { id: "done", name: "Done", done: true },
];

export interface Project {
  id: string; name: string; description: string | null; contactId: string | null; clientName: string | null;
  status: ProjectStatus; billingType: BillingType; startDate: string | null; dueDate: string | null;
  ownerId: string | null; members: string[]; color: string; createdBy: string | null; createdAt: string; updatedAt: string;
  lastInvoicedOn: string | null; invoiceId: string | null; completedAt: string | null;
}
export interface ProjectSummary extends Project { taskCount: number; doneCount: number; overdueCount: number; minutes: number; ownerName: string | null }

export interface Task {
  /** null = a task on its own, not in any project */
  id: string; projectId: string | null; title: string; description: string | null; stage: string; priority: Priority;
  assigneeId: string | null; dueDate: string | null; repeat: Repeat; checklist: { text: string; done: boolean }[];
  position: number; completedAt: string | null; createdBy: string | null; createdAt: string; updatedAt: string;
  /** One-off reminder (ISO time) for the assignee and whoever set it; remindedAt once sent. */
  remindAt: string | null; remindBy: string | null; remindedAt: string | null;
  /** true = left out of the client's month-end report (internal work) */
  clientHidden: boolean;
  /** The service this work is for (Settings → Services, e.g. "SEO"); null = not tagged */
  service: string | null;
}
export interface TaskRow extends Task { assigneeName: string | null; projectName: string | null; commentCount: number; minutes: number; createdByName: string | null }
export interface Comment { id: string; taskId: string; userId: string | null; userName: string | null; body: string; createdAt: string }
export interface TimeLog { id: string; projectId: string; taskId: string | null; userId: string | null; userName: string | null; taskTitle: string | null; minutes: number; date: string; note: string | null; createdAt: string }
export interface Activity { id: string; projectId: string | null; taskId: string | null; userId: string | null; userName: string | null; kind: string; text: string; taskTitle: string | null; projectName: string | null; createdAt: string }

const TASK_TABLE = `
  id TEXT PRIMARY KEY, projectId TEXT REFERENCES Project(id) ON DELETE CASCADE,
  title TEXT NOT NULL, description TEXT, stage TEXT NOT NULL, priority TEXT NOT NULL DEFAULT 'normal',
  assigneeId TEXT, dueDate TEXT, repeat TEXT NOT NULL DEFAULT 'none', checklist TEXT NOT NULL DEFAULT '[]',
  position REAL NOT NULL DEFAULT 0, completedAt TEXT, createdBy TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
  remindAt TEXT, remindBy TEXT, remindedAt TEXT, dueNotice TEXT, clientHidden INTEGER NOT NULL DEFAULT 0, service TEXT`;
const ACTIVITY_TABLE = `id TEXT PRIMARY KEY, projectId TEXT, taskId TEXT, userId TEXT, kind TEXT NOT NULL, text TEXT NOT NULL, createdAt TEXT NOT NULL`;

let ready = false;
function d() {
  const g = getDb();
  if (!ready) {
    g.exec(`
      CREATE TABLE IF NOT EXISTS Project (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, contactId TEXT, clientName TEXT,
        status TEXT NOT NULL DEFAULT 'active', billingType TEXT NOT NULL DEFAULT 'none', amount INTEGER NOT NULL DEFAULT 0,
        startDate TEXT, dueDate TEXT, ownerId TEXT, members TEXT NOT NULL DEFAULT '[]', color TEXT NOT NULL DEFAULT '#2563eb',
        lastInvoicedOn TEXT, createdBy TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_project_contact ON Project(contactId);
      CREATE TABLE IF NOT EXISTS ProjectTask (${TASK_TABLE});
      CREATE INDEX IF NOT EXISTS idx_ptask_project ON ProjectTask(projectId);
      CREATE INDEX IF NOT EXISTS idx_ptask_assignee ON ProjectTask(assigneeId);
      CREATE TABLE IF NOT EXISTS ProjectComment (
        id TEXT PRIMARY KEY, taskId TEXT NOT NULL REFERENCES ProjectTask(id) ON DELETE CASCADE,
        userId TEXT, body TEXT NOT NULL, createdAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_pcomment_task ON ProjectComment(taskId);
      CREATE TABLE IF NOT EXISTS ProjectTime (
        id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES Project(id) ON DELETE CASCADE, taskId TEXT,
        userId TEXT, minutes INTEGER NOT NULL, date TEXT NOT NULL, note TEXT, billable INTEGER NOT NULL DEFAULT 1,
        invoiceId TEXT, createdAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ptime_project ON ProjectTime(projectId);
      CREATE TABLE IF NOT EXISTS ProjectTemplate (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, billingType TEXT NOT NULL DEFAULT 'none', amount INTEGER NOT NULL DEFAULT 0,
        tasks TEXT NOT NULL DEFAULT '[]', createdAt TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ProjectActivity (
        ${ACTIVITY_TABLE}
      );
      CREATE INDEX IF NOT EXISTS idx_pact_project ON ProjectActivity(projectId, createdAt);
      CREATE INDEX IF NOT EXISTS idx_pact_task ON ProjectActivity(taskId);
    `);
    // v2: no money in Projects, reminders, invoice link
    const cols = (t: string) => (g.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
    const pc = cols("Project"), tc = cols("ProjectTask");
    if (!pc.includes("invoiceId")) g.exec("ALTER TABLE Project ADD COLUMN invoiceId TEXT");
    if (!pc.includes("completedAt")) g.exec("ALTER TABLE Project ADD COLUMN completedAt TEXT");
    for (const c of ["remindAt", "remindBy", "remindedAt", "dueNotice"]) if (!tc.includes(c)) g.exec(`ALTER TABLE ProjectTask ADD COLUMN ${c} TEXT`);
    // Speed: time per task (every task list sums it), due dates (reminders, overdue counts)
    g.exec(`CREATE INDEX IF NOT EXISTS idx_ptime_task ON ProjectTime(taskId);
      CREATE INDEX IF NOT EXISTS idx_ptask_due ON ProjectTask(dueDate);
      CREATE INDEX IF NOT EXISTS idx_project_status ON Project(status);`);
    // v4: month-end client reports (a task can be kept off them; a note per project or client per month)
    if (!tc.includes("clientHidden")) g.exec("ALTER TABLE ProjectTask ADD COLUMN clientHidden INTEGER NOT NULL DEFAULT 0");
    // v5: services (tag a task with the service it's for) and month-end results per service
    if (!tc.includes("service")) g.exec("ALTER TABLE ProjectTask ADD COLUMN service TEXT");
    g.exec(`CREATE TABLE IF NOT EXISTS ProjectReportResult (
      scope TEXT NOT NULL, month TEXT NOT NULL, service TEXT NOT NULL, rows TEXT NOT NULL DEFAULT '[]', updatedBy TEXT, updatedAt TEXT NOT NULL, PRIMARY KEY (scope, month, service))`);
    g.exec(`CREATE TABLE IF NOT EXISTS ProjectReportNote (
      scope TEXT NOT NULL, month TEXT NOT NULL, body TEXT NOT NULL, updatedBy TEXT, updatedAt TEXT NOT NULL, PRIMARY KEY (scope, month))`);
    g.exec("UPDATE Project SET billingType = 'fixed' WHERE billingType = 'hourly'; UPDATE ProjectTemplate SET billingType = 'fixed' WHERE billingType = 'hourly'");
    // v3: tasks (and their history) can stand on their own, outside any project. SQLite can't drop
    // NOT NULL in place, so the two tables are rebuilt once, with foreign keys paused so comments survive.
    const notNull = (t: string) => (g.prepare(`PRAGMA table_info(${t})`).all() as { name: string; notnull: number }[]).find((c) => c.name === "projectId")?.notnull === 1;
    if (notNull("ProjectTask") || notNull("ProjectActivity")) {
      g.pragma("foreign_keys = OFF");
      try {
        g.transaction(() => {
          for (const [t, def] of [["ProjectTask", TASK_TABLE], ["ProjectActivity", ACTIVITY_TABLE]] as const) {
            if (!notNull(t)) continue;
            const names = (g.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name).join(", ");
            g.exec(`CREATE TABLE ${t}_v3 (${def}); INSERT INTO ${t}_v3 (${names}) SELECT ${names} FROM ${t}; DROP TABLE ${t}; ALTER TABLE ${t}_v3 RENAME TO ${t};`);
          }
          g.exec(`CREATE INDEX IF NOT EXISTS idx_ptask_project ON ProjectTask(projectId); CREATE INDEX IF NOT EXISTS idx_ptask_assignee ON ProjectTask(assigneeId);
            CREATE INDEX IF NOT EXISTS idx_pact_project ON ProjectActivity(projectId, createdAt); CREATE INDEX IF NOT EXISTS idx_pact_task ON ProjectActivity(taskId);`);
        })();
      } finally { g.pragma("foreign_keys = ON"); }
    }
    ready = true;
  }
  return g;
}

/** The database with the Projects tables ready (for lib/projects-report.ts). */
export const projectsDb = () => d();
const now = () => new Date().toISOString();
/** Today's date in the team's timezone (Settings), so "due today" flips at local midnight. */
export const teamTz = () => db.settings.get("game.tz") || "Asia/Kolkata";
export function dayKey(t: number = Date.now()): string {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: teamTz() }).format(new Date(t)); } catch { return new Date(t).toISOString().slice(0, 10); }
}
const today = () => dayKey();

// ── Stages (the business's own task columns) ────────────────────────────────

let stagesCache: { raw: string | null; stages: Stage[] } | null = null;
export function getStages(): Stage[] {
  const raw = db.settings.get("projects.stages");
  if (stagesCache && stagesCache.raw === raw) return stagesCache.stages; // parsed once per change, not on every call
  let stages = DEFAULT_STAGES;
  try {
    const v = raw ? JSON.parse(raw) : null;
    if (Array.isArray(v) && v.length >= 2) stages = v.filter((s) => s && typeof s.id === "string" && typeof s.name === "string").map((s) => ({ id: s.id, name: s.name, done: !!s.done }));
  } catch { /* fall back */ }
  stagesCache = { raw, stages };
  return stages;
}
export function setStages(stages: Stage[]) {
  db.settings.setMany({ "projects.stages": JSON.stringify(stages) });
  // Tasks in a column that was removed move to the first column
  const ids = stages.map((s) => s.id);
  d().prepare(`UPDATE ProjectTask SET stage = ? WHERE stage NOT IN (${ids.map(() => "?").join(",")})`).run(stages[0].id, ...ids);
  syncCompleted();
}
// ── Services (what a task is for: e.g. Website, Google Ads; empty = the feature is off) ──

export interface Service { id: string; name: string }
let servicesCache: { raw: string | null; list: Service[] } | null = null;
export function getServices(): Service[] {
  const raw = db.settings.get("projects.services");
  if (servicesCache && servicesCache.raw === raw) return servicesCache.list;
  let list: Service[] = [];
  try {
    const v = raw ? JSON.parse(raw) : null;
    if (Array.isArray(v)) list = v.filter((s) => s && typeof s.id === "string" && typeof s.name === "string").map((s) => ({ id: s.id, name: s.name }));
  } catch { /* none */ }
  servicesCache = { raw, list };
  return list;
}
/** Save the list. Tasks tagged with a service that was removed keep the tag hidden (it comes back if the service is re-added). */
export function setServices(list: Service[]) { db.settings.setMany({ "projects.services": JSON.stringify(list) }); }
export const serviceName = (id: string | null | undefined) => (id ? getServices().find((s) => s.id === id)?.name ?? null : null);

const doneIds = () => getStages().filter((s) => s.done).map((s) => s.id);
/** Keep completedAt in step with which columns count as done. */
function syncCompleted() {
  const done = doneIds();
  const ph = done.map(() => "?").join(",") || "''";
  // A column that now counts as done: its tasks finished when they were last changed, not today (keeps client reports right)
  d().prepare(`UPDATE ProjectTask SET completedAt = COALESCE(completedAt, updatedAt) WHERE stage IN (${ph})`).run(...done);
  d().prepare(`UPDATE ProjectTask SET completedAt = NULL WHERE stage NOT IN (${ph})`).run(...done);
}

// ── Projects ────────────────────────────────────────────────────────────────

type ProjectRaw = Omit<Project, "members"> & { members: string };
const parseProject = (r: ProjectRaw): Project => {
  const { amount: _a, ...rest } = r as ProjectRaw & { amount?: unknown }; // legacy column, never sent
  void _a;
  return { ...rest, members: (() => { try { return JSON.parse(r.members) as string[]; } catch { return []; } })() };
};

export type Viewer = { id: string; role: string; appRoles?: { projects?: string } | null };
/** Admins and Project managers see everything; members see projects they own, are on, or have a task in. */
export const seesAllProjects = (u: Viewer) => u.role === "admin" || u.appRoles?.projects === "manager";
export function canSeeProject(u: Viewer, p: Project): boolean {
  if (seesAllProjects(u) || p.ownerId === u.id || p.createdBy === u.id || p.members.includes(u.id)) return true;
  return isAssignedIn(p.id, u.id);
}
/** Has this person been given a task in the project? */
export const isAssignedIn = (projectId: string, userId: string) => !!d().prepare("SELECT 1 FROM ProjectTask WHERE projectId = ? AND assigneeId = ?").get(projectId, userId);

/** Ids of every project this person may see, in one query (null = all of them). Use for lists instead of canSeeProject per row. */
export function visibleProjectIds(u: Viewer): Set<string> | null {
  if (seesAllProjects(u)) return null;
  const rows = d().prepare(`SELECT id FROM Project WHERE ownerId = ? OR createdBy = ? OR instr(members, ?) > 0
    UNION SELECT DISTINCT projectId FROM ProjectTask WHERE assigneeId = ? AND projectId IS NOT NULL`).all(u.id, u.id, `"${u.id}"`, u.id) as { id: string }[];
  return new Set(rows.map((r) => r.id));
}
/** A task on its own is seen by whoever made it, whoever it's assigned to, and admins / Project managers.
 *  Pass `visible` (from visibleProjectIds) when checking many tasks. */
export function canSeeTask(u: Viewer, t: Pick<Task, "projectId" | "createdBy" | "assigneeId">, visible?: Set<string> | null): boolean {
  if (seesAllProjects(u) || t.createdBy === u.id || t.assigneeId === u.id) return true;
  if (!t.projectId) return false;
  if (visible !== undefined) return !visible || visible.has(t.projectId);
  const p = getProject(t.projectId);
  return !!p && canSeeProject(u, p);
}

export function getProject(id: string): Project | null {
  const r = d().prepare("SELECT * FROM Project WHERE id = ?").get(id) as ProjectRaw | undefined;
  return r ? parseProject(r) : null;
}

/** SQL that limits Project p to what this person may see (empty for admins / Project managers). */
function visibleSql(u: Viewer, alias = "p"): { sql: string; args: unknown[] } {
  if (seesAllProjects(u)) return { sql: "", args: [] };
  return { sql: `(${alias}.ownerId = ? OR ${alias}.createdBy = ? OR instr(${alias}.members, ?) > 0 OR ${alias}.id IN (SELECT projectId FROM ProjectTask WHERE assigneeId = ? AND projectId IS NOT NULL))`,
    args: [u.id, u.id, `"${u.id}"`, u.id] };
}

export function listProjects(u: Viewer, f: { status?: string; contactId?: string; q?: string } = {}): ProjectSummary[] {
  const done = doneIds(), ph = done.map(() => "?").join(",") || "''", t = today();
  // Visibility, status and client are filtered in SQL, so the per-project counts only run for rows that are shown
  const where: string[] = [], args: unknown[] = [];
  const vis = visibleSql(u);
  if (vis.sql) { where.push(vis.sql); args.push(...vis.args); }
  if (f.status === "open") where.push("p.status NOT IN ('completed','cancelled')");
  else if (f.status && f.status !== "all") { where.push("p.status = ?"); args.push(f.status); }
  if (f.contactId) { where.push("p.contactId = ?"); args.push(f.contactId); }
  const rows = d().prepare(`
    SELECT p.*, u.name AS ownerName,
      (SELECT COUNT(*) FROM ProjectTask k WHERE k.projectId = p.id) AS taskCount,
      (SELECT COUNT(*) FROM ProjectTask k WHERE k.projectId = p.id AND k.stage IN (${ph})) AS doneCount,
      (SELECT COUNT(*) FROM ProjectTask k WHERE k.projectId = p.id AND k.stage NOT IN (${ph}) AND k.dueDate IS NOT NULL AND k.dueDate < ?) AS overdueCount,
      (SELECT COALESCE(SUM(minutes),0) FROM ProjectTime m WHERE m.projectId = p.id) AS minutes
    FROM Project p LEFT JOIN User u ON u.id = p.ownerId
    ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'planning' THEN 1 WHEN 'on_hold' THEN 2 ELSE 3 END, COALESCE(p.dueDate, '9999') , p.createdAt DESC`)
    .all(...done, ...done, t, ...args) as (ProjectRaw & Omit<ProjectSummary, keyof Project>)[];
  const q = (f.q ?? "").trim().toLowerCase();
  return rows.map((r) => ({ ...parseProject(r), taskCount: r.taskCount, doneCount: r.doneCount, overdueCount: r.overdueCount, minutes: r.minutes, ownerName: r.ownerName }) as ProjectSummary)
    .filter((p) => !q || [p.name, p.clientName].some((v) => (v ?? "").toLowerCase().includes(q)));
}

export type ProjectInput = {
  name: string; description?: string | null; contactId?: string | null; clientName?: string | null; status?: ProjectStatus;
  billingType?: BillingType; startDate?: string | null; dueDate?: string | null; ownerId?: string | null; members?: string[]; color?: string;
};

export function createProject(v: ProjectInput, userId: string | null, templateId?: string | null): Project {
  const id = createId(), ts = now();
  const tpl = templateId ? getTemplate(templateId) : null;
  d().prepare(`INSERT INTO Project (id, name, description, contactId, clientName, status, billingType, startDate, dueDate, ownerId, members, color, createdBy, createdAt, updatedAt)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, v.name, v.description ?? null, v.contactId ?? null, v.clientName ?? null, v.status ?? "active",
    v.billingType ?? tpl?.billingType ?? "fixed", v.startDate ?? today(), v.dueDate ?? null, v.ownerId ?? userId,
    JSON.stringify(v.members ?? []), v.color ?? "#2563eb", userId, ts, ts);
  if (tpl) {
    const first = getStages()[0].id;
    const start = Date.parse((v.startDate ?? today()) + "T00:00:00Z");
    tpl.tasks.forEach((t, i) => createTask({
      projectId: id, title: t.title, description: t.description ?? null, stage: first, priority: t.priority ?? "normal", repeat: t.repeat ?? "none",
      dueDate: t.dueInDays != null ? new Date(start + t.dueInDays * 864e5).toISOString().slice(0, 10) : null,
      checklist: (t.checklist ?? []).map((text) => ({ text, done: false })), position: i, service: t.service ?? null,
    }, userId));
  }
  return getProject(id)!;
}

export function updateProject(id: string, v: Partial<ProjectInput> & { lastInvoicedOn?: string | null; invoiceId?: string | null }): Project | null {
  const cur = getProject(id);
  if (!cur) return null;
  const m = { ...cur, ...Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)) } as Project;
  const completedAt = m.status === "completed" ? cur.completedAt ?? now() : null;
  d().prepare(`UPDATE Project SET name=?, description=?, contactId=?, clientName=?, status=?, billingType=?, startDate=?, dueDate=?, ownerId=?, members=?, color=?, lastInvoicedOn=?, invoiceId=?, completedAt=?, updatedAt=? WHERE id=?`)
    .run(m.name, m.description, m.contactId, m.clientName, m.status, m.billingType, m.startDate, m.dueDate, m.ownerId, JSON.stringify(m.members ?? []), m.color, m.lastInvoicedOn, m.invoiceId, completedAt, now(), id);
  return getProject(id);
}

export function deleteProject(id: string) {
  const g = d();
  g.transaction(() => {
    g.prepare("DELETE FROM ProjectComment WHERE taskId IN (SELECT id FROM ProjectTask WHERE projectId = ?)").run(id);
    g.prepare("DELETE FROM ProjectTime WHERE projectId = ?").run(id);
    g.prepare("DELETE FROM ProjectTask WHERE projectId = ?").run(id);
    g.prepare("DELETE FROM ProjectActivity WHERE projectId = ?").run(id);
    g.prepare("DELETE FROM ProjectReportNote WHERE scope = ?").run(`p:${id}`);
    g.prepare("DELETE FROM ProjectReportResult WHERE scope = ?").run(`p:${id}`);
    g.prepare("DELETE FROM Project WHERE id = ?").run(id);
  })();
}

// ── Tasks ───────────────────────────────────────────────────────────────────

type TaskRaw = Omit<Task, "checklist" | "clientHidden"> & { checklist: string; clientHidden: number | boolean };
const parseTask = <T extends TaskRaw>(r: T) => ({ ...r, clientHidden: !!r.clientHidden, checklist: (() => { try { return JSON.parse(r.checklist); } catch { return []; } })() });

const TASK_SELECT = `SELECT k.*, u.name AS assigneeName, p.name AS projectName, cb.name AS createdByName,
  (SELECT COUNT(*) FROM ProjectComment c WHERE c.taskId = k.id) AS commentCount,
  (SELECT COALESCE(SUM(minutes),0) FROM ProjectTime m WHERE m.taskId = k.id) AS minutes
  FROM ProjectTask k LEFT JOIN User u ON u.id = k.assigneeId LEFT JOIN User cb ON cb.id = k.createdBy LEFT JOIN Project p ON p.id = k.projectId`;

export function getTask(id: string): TaskRow | null {
  const r = d().prepare(`${TASK_SELECT} WHERE k.id = ?`).get(id) as (TaskRaw & TaskRow) | undefined;
  return r ? (parseTask(r) as TaskRow) : null;
}
export function listTasks(f: { projectId?: string; assigneeId?: string; open?: boolean; standalone?: boolean; viewer?: Viewer } = {}): TaskRow[] {
  const where: string[] = [], args: unknown[] = [];
  // Only tasks this person may see: theirs, ones they made, and those in projects they can open
  if (f.viewer && !seesAllProjects(f.viewer)) {
    const vis = visibleSql(f.viewer, "p");
    where.push(`(k.createdBy = ? OR k.assigneeId = ? OR (p.id IS NOT NULL AND ${vis.sql}))`); args.push(f.viewer.id, f.viewer.id, ...vis.args);
  }
  if (f.projectId) { where.push("k.projectId = ?"); args.push(f.projectId); }
  if (f.standalone) where.push("k.projectId IS NULL");
  if (f.assigneeId) { where.push("k.assigneeId = ?"); args.push(f.assigneeId); }
  if (f.open) { const done = doneIds(); where.push(`k.stage NOT IN (${done.map(() => "?").join(",") || "''"})`); args.push(...done); where.push("(p.id IS NULL OR p.status NOT IN ('completed','cancelled'))"); }
  return (d().prepare(`${TASK_SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY k.position, k.createdAt`).all(...args) as (TaskRaw & TaskRow)[]).map((r) => parseTask(r) as TaskRow);
}

export type TaskInput = {
  projectId: string | null; title: string; description?: string | null; stage?: string; priority?: Priority; assigneeId?: string | null;
  dueDate?: string | null; repeat?: Repeat; checklist?: { text: string; done: boolean }[]; position?: number; remindAt?: string | null; clientHidden?: boolean;
  service?: string | null;
};

export function createTask(v: TaskInput, userId: string | null): TaskRow {
  const id = createId(), ts = now();
  const stage = v.stage && getStages().some((s) => s.id === v.stage) ? v.stage : getStages()[0].id;
  const pos = v.position ?? ((d().prepare("SELECT COALESCE(MAX(position), 0) AS m FROM ProjectTask WHERE projectId IS ? AND stage = ?").get(v.projectId, stage) as { m: number }).m + 1);
  d().prepare(`INSERT INTO ProjectTask (id, projectId, title, description, stage, priority, assigneeId, dueDate, repeat, checklist, position, completedAt, createdBy, createdAt, updatedAt, remindAt, remindBy, clientHidden, service)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, v.projectId, v.title, v.description ?? null, stage, v.priority ?? "normal", v.assigneeId ?? null, v.dueDate ?? null,
    v.repeat ?? "none", JSON.stringify(v.checklist ?? []), pos, doneIds().includes(stage) ? ts : null, userId, ts, ts, v.remindAt ?? null, v.remindAt ? userId : null, v.clientHidden ? 1 : 0, v.service ?? null);
  return getTask(id)!;
}

/** Update a task. Moving a repeating task into a done column creates its next occurrence. Returns the task and any new copy. */
export function updateTask(id: string, v: Partial<TaskInput>, userId: string | null): { task: TaskRow; next: TaskRow | null } | null {
  const cur = getTask(id);
  if (!cur) return null;
  const m = { ...cur, ...Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)) } as TaskRow;
  if (!getStages().some((s) => s.id === m.stage)) m.stage = cur.stage;
  const done = doneIds();
  const nowDone = done.includes(m.stage), wasDone = done.includes(cur.stage);
  const completedAt = nowDone ? cur.completedAt ?? now() : null;
  // A new or changed reminder is sent again; a changed due date gets fresh due-date reminders
  const remindChanged = v.remindAt !== undefined && v.remindAt !== cur.remindAt;
  const remindBy = remindChanged ? (v.remindAt ? userId : null) : cur.remindBy;
  const remindedAt = remindChanged ? null : cur.remindedAt;
  d().prepare(`UPDATE ProjectTask SET projectId=?, title=?, description=?, stage=?, priority=?, assigneeId=?, dueDate=?, repeat=?, checklist=?, position=?, completedAt=?, remindAt=?, remindBy=?, remindedAt=?, clientHidden=?, service=?, updatedAt=? WHERE id=?`)
    .run(m.projectId ?? null, m.title, m.description, m.stage, m.priority, m.assigneeId, m.dueDate, m.repeat, JSON.stringify(m.checklist ?? []), m.position, completedAt, m.remindAt ?? null, remindBy, remindedAt, m.clientHidden ? 1 : 0, m.service ?? null, now(), id);
  // Time logged on a task moves with it to another project (a task taken out of projects leaves its time where it was)
  if (m.projectId && m.projectId !== cur.projectId) d().prepare("UPDATE ProjectTime SET projectId = ? WHERE taskId = ?").run(m.projectId, id);
  let next: TaskRow | null = null;
  if (nowDone && !wasDone && m.repeat !== "none") {
    // Repeat: same task, next day / weekday / week / month, back in the first column with the checklist unticked
    const from = m.dueDate ?? today(), due = nextDue(from, m.repeat);
    // Ticked, unticked and ticked again: the next one already exists, don't add another
    const already = d().prepare("SELECT id FROM ProjectTask WHERE id <> ? AND projectId IS ? AND title = ? AND repeat = ? AND dueDate = ? AND createdAt >= ? LIMIT 1")
      .get(id, m.projectId ?? null, m.title, m.repeat, due, cur.createdAt) as { id: string } | undefined;
    if (already) return { task: getTask(id)!, next: null };
    // The reminder moves forward with the due date (same time of day, same days before)
    const shift = Date.parse(due + "T00:00:00Z") - Date.parse(from + "T00:00:00Z");
    const remindAt = m.remindAt ? new Date(Date.parse(m.remindAt) + shift).toISOString() : null;
    next = createTask({ projectId: m.projectId ?? null, title: m.title, description: m.description, priority: m.priority, assigneeId: m.assigneeId,
      dueDate: due, repeat: m.repeat, checklist: (m.checklist ?? []).map((c) => ({ ...c, done: false })), remindAt, clientHidden: m.clientHidden, service: m.service }, userId);
  }
  return { task: getTask(id)!, next };
}

/** The next due date after `from` for a repeat, never in the past (finishing late doesn't pile up old copies). */
export function nextDue(from: string, repeat: Repeat): string {
  const t = today();
  const dt = new Date(from + "T00:00:00Z");
  const monthDay = new Date(from + "T00:00:00Z").getUTCDate();
  const step = () => stepRepeat(dt, repeat, monthDay);
  step();
  for (let i = 0; i < 400 && dt.toISOString().slice(0, 10) < t; i++) step();
  return dt.toISOString().slice(0, 10);
}

export function deleteTask(id: string) {
  d().prepare("DELETE FROM ProjectComment WHERE taskId = ?").run(id);
  d().prepare("UPDATE ProjectTime SET taskId = NULL WHERE taskId = ?").run(id);
  d().prepare("DELETE FROM ProjectTask WHERE id = ?").run(id);
  d().prepare("UPDATE ProjectActivity SET taskId = NULL WHERE taskId = ?").run(id);
}

// ── Comments ────────────────────────────────────────────────────────────────

export function listComments(taskId: string): Comment[] {
  return d().prepare("SELECT c.*, u.name AS userName FROM ProjectComment c LEFT JOIN User u ON u.id = c.userId WHERE c.taskId = ? ORDER BY c.createdAt").all(taskId) as Comment[];
}
export function addComment(taskId: string, userId: string, body: string): Comment {
  const id = createId();
  d().prepare("INSERT INTO ProjectComment (id, taskId, userId, body, createdAt) VALUES (?,?,?,?,?)").run(id, taskId, userId, body, now());
  return d().prepare("SELECT c.*, u.name AS userName FROM ProjectComment c LEFT JOIN User u ON u.id = c.userId WHERE c.id = ?").get(id) as Comment;
}
export function deleteComment(id: string) { d().prepare("DELETE FROM ProjectComment WHERE id = ?").run(id); }
export const getComment = (id: string) => (d().prepare("SELECT * FROM ProjectComment WHERE id = ?").get(id) as Comment | undefined) ?? null;

// ── Time ────────────────────────────────────────────────────────────────────

export function listTime(projectId: string): TimeLog[] {
  return d().prepare(`SELECT m.id, m.projectId, m.taskId, m.userId, m.minutes, m.date, m.note, m.createdAt, u.name AS userName, k.title AS taskTitle FROM ProjectTime m
    LEFT JOIN User u ON u.id = m.userId LEFT JOIN ProjectTask k ON k.id = m.taskId WHERE m.projectId = ? ORDER BY m.date DESC, m.createdAt DESC`).all(projectId) as TimeLog[];
}
export function addTime(v: { projectId: string; taskId?: string | null; userId: string; minutes: number; date: string; note?: string | null }): TimeLog {
  const id = createId();
  d().prepare("INSERT INTO ProjectTime (id, projectId, taskId, userId, minutes, date, note, createdAt) VALUES (?,?,?,?,?,?,?,?)")
    .run(id, v.projectId, v.taskId ?? null, v.userId, v.minutes, v.date, v.note ?? null, now());
  return listTime(v.projectId).find((x) => x.id === id)!;
}
export const getTime = (id: string) => (d().prepare("SELECT id, projectId, taskId, userId, minutes, date, note, createdAt FROM ProjectTime WHERE id = ?").get(id) as TimeLog | undefined) ?? null;
export function deleteTime(id: string) { d().prepare("DELETE FROM ProjectTime WHERE id = ?").run(id); }

// ── Activity (history of every change) ──────────────────────────────────────

export function logActivity(v: { projectId: string | null; taskId?: string | null; userId: string | null; kind: string; text: string }) {
  d().prepare("INSERT INTO ProjectActivity (id, projectId, taskId, userId, kind, text, createdAt) VALUES (?,?,?,?,?,?,?)")
    .run(createId(), v.projectId, v.taskId ?? null, v.userId, v.kind, v.text.slice(0, 500), now());
}
/** Newest first. Pass projectIds to limit a cross-project feed to what the viewer can see. */
export function listActivity(f: { projectId?: string; taskId?: string; projectIds?: string[]; taskIds?: string[]; limit?: number }): Activity[] {
  const where: string[] = [], args: unknown[] = [];
  if (f.projectId) { where.push("a.projectId = ?"); args.push(f.projectId); }
  if (f.taskId) { where.push("a.taskId = ?"); args.push(f.taskId); }
  // Feed: activity in these projects, or on these (standalone) tasks
  if (f.projectIds || f.taskIds) {
    const ors: string[] = [];
    if (f.projectIds?.length) { ors.push(`a.projectId IN (${f.projectIds.map(() => "?").join(",")})`); args.push(...f.projectIds); }
    if (f.taskIds?.length) { ors.push(`a.taskId IN (${f.taskIds.map(() => "?").join(",")})`); args.push(...f.taskIds); }
    if (!ors.length) return [];
    where.push(`(${ors.join(" OR ")})`);
  }
  return d().prepare(`SELECT a.*, u.name AS userName, k.title AS taskTitle, p.name AS projectName FROM ProjectActivity a
    LEFT JOIN User u ON u.id = a.userId LEFT JOIN ProjectTask k ON k.id = a.taskId LEFT JOIN Project p ON p.id = a.projectId
    ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY a.createdAt DESC LIMIT ?`).all(...args, Math.min(f.limit ?? 50, 200)) as Activity[];
}
/** Everyone who took part in a task's comments. */
export function commenters(taskId: string): string[] {
  return (d().prepare("SELECT DISTINCT userId FROM ProjectComment WHERE taskId = ? AND userId IS NOT NULL").all(taskId) as { userId: string }[]).map((r) => r.userId);
}

// ── Reminders (run every minute) ────────────────────────────────────────────

/** Open tasks in open projects that may need a reminder: a one-off reminder now due, or a due date within a day
 *  that hasn't had its last ("overdue") notice yet. Runs every minute, so only the needed columns, filtered in SQL. */
export type ReminderRow = Pick<Task, "id" | "projectId" | "title" | "assigneeId" | "dueDate" | "remindAt" | "remindBy" | "remindedAt" | "createdBy">
  & { projectName: string | null; ownerId: string | null; dueNotice: string | null };
export function reminderCandidates(tomorrowKey: string): ReminderRow[] {
  const done = doneIds(), ph = done.map(() => "?").join(",") || "''";
  return d().prepare(`SELECT k.id, k.projectId, k.title, k.assigneeId, k.dueDate, k.remindAt, k.remindBy, k.remindedAt, k.createdBy, k.dueNotice,
      p.name AS projectName, p.ownerId AS ownerId
    FROM ProjectTask k LEFT JOIN Project p ON p.id = k.projectId
    WHERE k.stage NOT IN (${ph}) AND (p.id IS NULL OR p.status NOT IN ('completed','cancelled'))
      AND ((k.remindAt IS NOT NULL AND k.remindedAt IS NULL AND k.remindAt <= ?)
        OR (k.dueDate IS NOT NULL AND k.dueDate <= ? AND (k.dueNotice IS NULL OR k.dueNotice <> 'overdue:' || k.dueDate)))`)
    .all(...done, now(), tomorrowKey) as ReminderRow[];
}
export function markReminded(id: string) { d().prepare("UPDATE ProjectTask SET remindedAt = ? WHERE id = ?").run(now(), id); }
export function markDueNotice(id: string, key: string) { d().prepare("UPDATE ProjectTask SET dueNotice = ? WHERE id = ?").run(key, id); }

// ── Templates ───────────────────────────────────────────────────────────────

export type TemplateTask = { title: string; description?: string | null; priority?: Priority; dueInDays?: number | null; repeat?: Repeat; checklist?: string[]; service?: string | null };
export interface Template { id: string; name: string; billingType: BillingType; tasks: TemplateTask[]; createdAt: string }

export function listTemplates(): Template[] {
  return (d().prepare("SELECT id, name, billingType, tasks, createdAt FROM ProjectTemplate ORDER BY name COLLATE NOCASE").all() as (Omit<Template, "tasks"> & { tasks: string })[])
    .map((r) => ({ ...r, tasks: JSON.parse(r.tasks || "[]") }));
}
export function getTemplate(id: string): Template | null {
  const r = d().prepare("SELECT id, name, billingType, tasks, createdAt FROM ProjectTemplate WHERE id = ?").get(id) as (Omit<Template, "tasks"> & { tasks: string }) | undefined;
  if (!r) return null;
  try { return { ...r, tasks: JSON.parse(r.tasks || "[]") }; } catch { return { ...r, tasks: [] }; }
}
export function saveTemplate(v: { id?: string; name: string; billingType: BillingType; tasks: TemplateTask[] }): Template | null {
  const id = v.id ?? createId();
  if (v.id) { if (!d().prepare("UPDATE ProjectTemplate SET name=?, billingType=?, amount=0, tasks=? WHERE id=?").run(v.name, v.billingType, JSON.stringify(v.tasks), id).changes) return null; }
  else d().prepare("INSERT INTO ProjectTemplate (id, name, billingType, amount, tasks, createdAt) VALUES (?,?,?,0,?,?)").run(id, v.name, v.billingType, JSON.stringify(v.tasks), now());
  return getTemplate(id)!;
}
export function deleteTemplate(id: string) { d().prepare("DELETE FROM ProjectTemplate WHERE id = ?").run(id); }
/** Turn an existing project's tasks into a template (due dates become "days after start"). */
export function templateFromProject(projectId: string, name: string): Template | null {
  const p = getProject(projectId);
  if (!p) return null;
  const start = Date.parse((p.startDate ?? p.createdAt.slice(0, 10)) + "T00:00:00Z");
  const tasks = listTasks({ projectId }).map((t) => ({
    title: t.title, description: t.description, priority: t.priority, repeat: t.repeat,
    dueInDays: t.dueDate ? Math.max(0, Math.round((Date.parse(t.dueDate + "T00:00:00Z") - start) / 864e5)) : null,
    checklist: t.checklist.map((c) => c.text), service: t.service,
  }));
  return saveTemplate({ name, billingType: p.billingType, tasks });
}

// ── Overview numbers ────────────────────────────────────────────────────────

export function overview(u: Viewer) {
  const projects = listProjects(u, { status: "open" });
  const t = today();
  const done = doneIds();
  const vis = visibleProjectIds(u);
  const mine = listTasks({ assigneeId: u.id, open: true });
  const weekAgo = dayKey(Date.now() - 6 * 864e5);
  const minutesWeek = (d().prepare("SELECT COALESCE(SUM(minutes),0) AS m FROM ProjectTime WHERE userId = ? AND date >= ?").get(u.id, weekAgo) as { m: number }).m;
  // Overdue across everything this person can see: a light query, not full task rows
  const ph = done.map(() => "?").join(",") || "''";
  const overdue = d().prepare(`SELECT k.projectId, k.createdBy, k.assigneeId FROM ProjectTask k LEFT JOIN Project p ON p.id = k.projectId
    WHERE k.stage NOT IN (${ph}) AND k.dueDate IS NOT NULL AND k.dueDate < ? AND (k.projectId IS NULL OR p.status NOT IN ('completed','cancelled'))`)
    .all(...done, t) as Pick<Task, "projectId" | "createdBy" | "assigneeId">[];
  const teamOverdue = overdue.filter((k) => canSeeTask(u, k, vis)).length;
  // Recent updates: everything for admins/managers; otherwise the projects they're in and their own standalone tasks
  const activity = !vis ? listActivity({ limit: 15 }) : listActivity({
    projectIds: [...vis],
    taskIds: (d().prepare("SELECT id FROM ProjectTask WHERE projectId IS NULL AND (createdBy = ? OR assigneeId = ?)").all(u.id, u.id) as { id: string }[]).map((r) => r.id),
    limit: 15,
  });
  return {
    activeProjects: projects.filter((p) => p.status === "active").length,
    retainers: projects.filter((p) => p.billingType === "retainer" && p.status === "active").length,
    myOverdue: mine.filter((k) => k.dueDate && k.dueDate < t),
    myToday: mine.filter((k) => k.dueDate === t),
    myUpcoming: mine.filter((k) => k.dueDate && k.dueDate > t).slice(0, 8),
    teamOverdue,
    minutesWeek,
    projects: projects.slice(0, 12),
    activity,
    doneStages: done,
  };
}

/** First use: two starter templates so a new business sees how templates work. Runs once. */
export function seedTemplates() {
  if (db.settings.get("projects.seeded")) return;
  db.settings.setMany({ "projects.seeded": "1" });
  if (listTemplates().length) return;
  saveTemplate({ name: "Website development", billingType: "fixed", tasks: [
    { title: "Kick-off call and requirements", dueInDays: 2, priority: "high", checklist: ["Pages and features list", "Logins and brand assets", "Timeline agreed"] },
    { title: "Sitemap and wireframes", dueInDays: 7 },
    { title: "Design approval from client", dueInDays: 12, priority: "high" },
    { title: "Build pages", dueInDays: 21 },
    { title: "Content, SEO basics and forms", dueInDays: 25, checklist: ["Meta titles", "Contact form tested", "Speed check"] },
    { title: "Client review and changes", dueInDays: 28 },
    { title: "Go live and handover", dueInDays: 30, priority: "high", checklist: ["Domain and SSL", "Analytics", "Backup", "Handover document"] },
  ] });
  saveTemplate({ name: "Monthly marketing retainer", billingType: "retainer", tasks: [
    { title: "Monthly content calendar", dueInDays: 3, repeat: "monthly" },
    { title: "Ad campaign check and optimisation", dueInDays: 7, repeat: "weekly" },
    { title: "Monthly report to client", dueInDays: 30, repeat: "monthly", priority: "high" },
  ] });
}
