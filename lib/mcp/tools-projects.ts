/** MCP tools for DBS Easy Projects: projects, their tasks and time. */
import { S, ToolError, findOne, isDate, limitOf, must, num, pick, str, team, userId, type Ctx, type Tool } from "./shared";

import * as projectsRoute from "@/app/api/projects/route";
import * as projectRoute from "@/app/api/projects/[id]/route";
import * as projectTasksRoute from "@/app/api/projects/tasks/route";
import * as projectTaskRoute from "@/app/api/projects/tasks/[taskId]/route";
import * as projectTimeRoute from "@/app/api/projects/[id]/time/route";
import * as overviewRoute from "@/app/api/projects/overview/route";
import * as metaRoute from "@/app/api/projects/meta/route";

type Project = Record<string, unknown> & { id: string; name: string; status: string; billingType: string; ownerId: string | null; minutes?: number };
type Task = Record<string, unknown> & { id: string; title: string; stage: string; projectId: string | null; assigneeId: string | null; completedAt: string | null };
type Stage = { id: string; name: string; done: boolean };

const hours = (minutes: unknown) => Math.round(((Number(minutes) || 0) / 60) * 10) / 10;
const projOut = (ctx: Ctx, p: Project) => ({
  id: p.id, name: p.name, client: p.clientName ?? null, status: p.status, type: p.billingType, ...pick(p, ["startDate", "dueDate", "description"]),
  lead: p.ownerName ?? null, tasks: p.taskCount !== undefined ? { total: p.taskCount, done: p.doneCount, overdue: p.overdueCount } : undefined,
  hours_logged: p.minutes !== undefined ? hours(p.minutes) : undefined, url: `${ctx.origin}/projects/p/${p.id}`,
});
const taskOut = (ctx: Ctx, t: Task, stages: Map<string, Stage>) => ({
  id: t.id, title: t.title, project: t.projectName ?? null, project_id: t.projectId, stage: stages.get(t.stage)?.name ?? t.stage, done: !!t.completedAt || !!stages.get(t.stage)?.done,
  ...pick(t, ["priority", "dueDate", "assigneeName", "repeat", "description"]), url: t.projectId ? `${ctx.origin}/projects/p/${t.projectId}` : `${ctx.origin}/projects/tasks`,
});

async function meta(ctx: Ctx) { return must(await ctx.call(metaRoute.GET, "/api/projects/meta")) as { stages: Stage[]; team: { id: string; name: string }[] }; }
async function projects(ctx: Ctx, status = "all") { return must(await ctx.call(projectsRoute.GET, "/api/projects", { query: { status } })) as { projects: Project[] }; }
async function projectId(ctx: Ctx, v: string) { return findOne((await projects(ctx)).projects, v, "project", (p) => [p.name, p.clientName as string]).id; }
function stageId(stages: Stage[], v: string) { return findOne(stages, v, "stage", (s) => [s.name]).id; }

export const PROJECT_TOOLS: Tool[] = [
  {
    name: "projects_overview", title: "Projects overview", app: "projects", readOnly: true,
    description: "Where Projects stands for the person: active projects and retainers, their own overdue, due-today and upcoming tasks, the team's overdue count and hours logged this week.",
    input: S.obj({}),
    run: async (ctx) => {
      const [o, m] = await Promise.all([must(await ctx.call(overviewRoute.GET, "/api/projects/overview")) as Record<string, unknown>, meta(ctx)]);
      const st = new Map(m.stages.map((s) => [s.id, s]));
      const tasks = (k: string) => ((o[k] as Task[]) ?? []).map((t) => taskOut(ctx, t, st));
      return { active_projects: o.activeProjects, retainers: o.retainers, team_overdue_tasks: o.teamOverdue, my_hours_this_week: hours(o.minutesWeek),
        my_overdue: tasks("myOverdue"), my_today: tasks("myToday"), my_upcoming: tasks("myUpcoming"), projects: ((o.projects as Project[]) ?? []).map((p) => projOut(ctx, p)) };
    },
  },
  {
    name: "search_projects", title: "Search projects", app: "projects", readOnly: true,
    description: "Projects the person can see, with task counts and hours. Open ones by default.",
    input: S.obj({
      query: S.str("Text to match in the project or client name"),
      status: S.str("open (default: not completed or cancelled), all, or one of planning, active, on_hold, completed, cancelled", { enum: ["open", "all", "planning", "active", "on_hold", "completed", "cancelled"] }),
      contact_id: S.str("Only projects for this contact"),
      limit: S.int("Max results (default 25, max 100)", { minimum: 1, maximum: 100 }),
    }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(projectsRoute.GET, "/api/projects", { query: { status: str(a.status) || "open", q: str(a.query) || undefined, contactId: str(a.contact_id) || undefined } })) as { projects: Project[] };
      return { total: r.projects.length, projects: r.projects.slice(0, limitOf(a.limit, 25)).map((p) => projOut(ctx, p)) };
    },
  },
  {
    name: "get_project", title: "Get a project", app: "projects", readOnly: true,
    description: "One project with its client, tasks, time logged and recent activity.",
    input: S.obj({ project: S.str("The project's id or name") }, ["project"]),
    run: async (ctx, a) => {
      const id = await projectId(ctx, str(a.project));
      const r = must(await ctx.call(projectRoute.GET, `/api/projects/${id}`, { params: { id } })) as { project: Project; client: Record<string, unknown> | null; tasks: Task[]; time: Record<string, unknown>[]; stages: Stage[]; activity: Record<string, unknown>[] };
      const st = new Map(r.stages.map((s) => [s.id, s]));
      const members = new Map((await team(ctx)).map((p) => [p.id, p.name]));
      const minutes = r.time.reduce((s, t) => s + (Number(t.minutes) || 0), 0);
      return { ...projOut(ctx, { ...r.project, minutes }), lead: r.project.ownerId ? members.get(r.project.ownerId) ?? null : null,
        members: ((r.project.members as string[]) ?? []).map((m) => members.get(m) ?? m),
        client: r.client ? pick(r.client, ["id", "name", "company", "phone", "email"]) : r.project.clientName ?? null,
        tasks: r.tasks.map((t) => taskOut(ctx, t, st)),
        time: r.time.slice(0, 50).map((t) => ({ date: t.date, hours: hours(t.minutes), by: t.userName, task: t.taskTitle ?? undefined, note: t.note ?? undefined })),
        activity: r.activity.slice(0, 15).map((x) => ({ at: x.createdAt, by: x.userName, text: x.text })) };
    },
  },
  {
    name: "create_project", title: "Create a project", app: "projects", readOnly: false,
    description: "Start a project. The person leads it unless another lead is named. Link a contact so the client's details fill in.",
    input: S.obj({
      name: S.str("Project name"), client_name: S.str("Client name (when no contact is linked)"), contact_id: S.str("The client's contact id"),
      description: S.str("What the project is"), type: S.str("fixed (default), retainer or none", { enum: ["fixed", "retainer", "none"] }),
      start_date: S.date("Start"), due_date: S.date("Due"), lead: S.str("\"me\" (default) or a teammate's name or id"),
    }, ["name"]),
    run: async (ctx, a) => {
      for (const k of ["start_date", "due_date"]) if (str(a[k]) && !isDate(str(a[k]))) throw new ToolError(`${k} must be YYYY-MM-DD`);
      const body = { name: str(a.name), clientName: str(a.client_name) || undefined, contactId: str(a.contact_id) || undefined, description: str(a.description) || undefined,
        billingType: str(a.type) || undefined, startDate: str(a.start_date) || undefined, dueDate: str(a.due_date) || undefined,
        ownerId: str(a.lead) ? userId(ctx, await team(ctx), str(a.lead)) : undefined };
      const p = must(await ctx.call(projectsRoute.POST, "/api/projects", { method: "POST", body })) as Project;
      return { created: true, ...projOut(ctx, p) };
    },
  },
  {
    name: "update_project", title: "Update a project", app: "projects", readOnly: false,
    description: "Change a project's status, dates, description, name or lead. Only the fields given are changed (the lead or a manager).",
    input: S.obj({
      project: S.str("The project's id or name"), name: S.str("New name"),
      status: S.str("planning, active, on_hold, completed or cancelled", { enum: ["planning", "active", "on_hold", "completed", "cancelled"] }),
      start_date: S.date("Start"), due_date: S.date("Due"), description: S.str("Description"), lead: S.str("\"me\" or a teammate's name or id"),
    }, ["project"]),
    run: async (ctx, a) => {
      const id = await projectId(ctx, str(a.project));
      const body: Record<string, unknown> = {};
      if (str(a.name)) body.name = str(a.name);
      if (str(a.status)) body.status = str(a.status);
      for (const [k, f] of [["start_date", "startDate"], ["due_date", "dueDate"]] as const) if (a[k] !== undefined) { if (str(a[k]) && !isDate(str(a[k]))) throw new ToolError(`${k} must be YYYY-MM-DD`); body[f] = str(a[k]) || null; }
      if (a.description !== undefined) body.description = str(a.description);
      if (str(a.lead)) body.ownerId = userId(ctx, await team(ctx), str(a.lead));
      if (!Object.keys(body).length) throw new ToolError("Nothing to change");
      const p = must(await ctx.call(projectRoute.PATCH, `/api/projects/${id}`, { method: "PATCH", params: { id }, body })) as Project;
      return { updated: true, changed: Object.keys(body), ...projOut(ctx, p) };
    },
  },
  {
    name: "list_project_tasks", title: "List project tasks", app: "projects", readOnly: true,
    description: "Open tasks in Projects: the person's own by default, everything they can see, or one project's tasks (done ones included).",
    input: S.obj({
      project: S.str("Only this project's tasks (id or name)"),
      mine_only: S.bool("Only tasks assigned to me (default true unless a project is given)"),
      include_done: S.bool("With a project: include finished tasks (default false)"),
    }),
    run: async (ctx, a) => {
      if (str(a.project)) {
        const id = await projectId(ctx, str(a.project));
        const r = must(await ctx.call(projectRoute.GET, `/api/projects/${id}`, { params: { id } })) as { project: Project; tasks: Task[]; stages: Stage[] };
        const st = new Map(r.stages.map((s) => [s.id, s]));
        const tasks = r.tasks.filter((t) => a.mine_only ? t.assigneeId === ctx.user.id : true).map((t) => taskOut(ctx, { ...t, projectName: r.project.name }, st)).filter((t) => a.include_done || !t.done);
        return { project: r.project.name, total: tasks.length, tasks: tasks.slice(0, 200) };
      }
      const mine = a.mine_only !== false;
      const r = must(await ctx.call(projectTasksRoute.GET, "/api/projects/tasks", { query: { mine: mine ? "1" : undefined } })) as { tasks: Task[]; stages: Stage[] };
      const st = new Map(r.stages.map((s) => [s.id, s]));
      return { total: r.tasks.length, tasks: r.tasks.slice(0, 200).map((t) => taskOut(ctx, t, st)) };
    },
  },
  {
    name: "create_project_task", title: "Create a project task", app: "projects", readOnly: false,
    description: "Add a task in a project, or on its own (no project). The assignee is notified.",
    input: S.obj({
      title: S.str("What to do"), project: S.str("The project's id or name (leave out for a task on its own)"),
      assignee: S.str("\"me\" or a teammate's name or id (default: me for a task on its own, nobody in a project)"),
      due_date: S.date("Due"), priority: S.str("low, normal (default), high or urgent", { enum: ["low", "normal", "high", "urgent"] }),
      description: S.str("Details"), stage: S.str("Starting column (default: the first)"),
    }, ["title"]),
    run: async (ctx, a) => {
      if (str(a.due_date) && !isDate(str(a.due_date))) throw new ToolError("due_date must be YYYY-MM-DD");
      const m = await meta(ctx);
      const body: Record<string, unknown> = { title: str(a.title), description: str(a.description) || undefined, dueDate: str(a.due_date) || undefined, priority: str(a.priority) || undefined };
      if (str(a.project)) body.projectId = await projectId(ctx, str(a.project));
      if (str(a.assignee)) body.assigneeId = userId(ctx, await team(ctx), str(a.assignee));
      if (str(a.stage)) body.stage = stageId(m.stages, str(a.stage));
      const t = must(await ctx.call(projectTasksRoute.POST, "/api/projects/tasks", { method: "POST", body })) as Task;
      return { created: true, ...taskOut(ctx, t, new Map(m.stages.map((s) => [s.id, s]))) };
    },
  },
  {
    name: "update_project_task", title: "Update a project task", app: "projects", readOnly: false,
    description: "Move a task to another column, mark it done, reassign it, or change its title, due date, priority or details. Only the fields given are changed.",
    input: S.obj({
      task_id: S.str("The task's id"), done: S.bool("true moves it to the Done column, false back to the first column"),
      stage: S.str("Column name (e.g. In progress, Review)"), assignee: S.str("\"me\", \"unassigned\", or a teammate's name or id"),
      due_date: S.date("Due, or \"\" to clear"), priority: S.str("low, normal, high or urgent", { enum: ["low", "normal", "high", "urgent"] }),
      title: S.str("New title"), description: S.str("Details"),
    }, ["task_id"]),
    run: async (ctx, a) => {
      const id = str(a.task_id);
      const m = await meta(ctx);
      const body: Record<string, unknown> = {};
      if (a.done !== undefined) { const s = m.stages.find((x) => x.done === !!a.done); if (!s) throw new ToolError("No matching column"); body.stage = s.id; }
      if (str(a.stage)) body.stage = stageId(m.stages, str(a.stage));
      if (a.assignee !== undefined) body.assigneeId = userId(ctx, await team(ctx), str(a.assignee));
      if (a.due_date !== undefined) { if (str(a.due_date) && !isDate(str(a.due_date))) throw new ToolError("due_date must be YYYY-MM-DD"); body.dueDate = str(a.due_date) || null; }
      if (str(a.priority)) body.priority = str(a.priority);
      if (str(a.title)) body.title = str(a.title);
      if (a.description !== undefined) body.description = str(a.description);
      if (!Object.keys(body).length) throw new ToolError("Nothing to change");
      const r = must(await ctx.call(projectTaskRoute.PATCH, `/api/projects/tasks/${id}`, { method: "PATCH", params: { taskId: id }, body })) as { task: Task };
      return { updated: true, changed: Object.keys(body), ...taskOut(ctx, r.task, new Map(m.stages.map((s) => [s.id, s]))) };
    },
  },
  {
    name: "log_time", title: "Log time on a project", app: "projects", readOnly: false,
    description: "Record time the person spent on a project (optionally on one of its tasks).",
    input: S.obj({
      project: S.str("The project's id or name"), hours: S.num("Time spent in hours (e.g. 1.5)"), minutes: S.int("Or in minutes"),
      date: S.date("Day it was done (default today)"), task_id: S.str("The task it was for"), note: S.str("What was done"),
    }, ["project"]),
    run: async (ctx, a) => {
      const minutes = Math.round(num(a.minutes) ?? (num(a.hours) ?? 0) * 60);
      if (!(minutes >= 1)) throw new ToolError("Give hours or minutes");
      if (str(a.date) && !isDate(str(a.date))) throw new ToolError("date must be YYYY-MM-DD");
      const id = await projectId(ctx, str(a.project));
      const log = must(await ctx.call(projectTimeRoute.POST, `/api/projects/${id}/time`, { method: "POST", params: { id }, body: { minutes, date: str(a.date) || undefined, taskId: str(a.task_id) || undefined, note: str(a.note) || undefined } })) as Record<string, unknown>;
      return { logged: true, hours: hours(log.minutes), date: log.date, url: `${ctx.origin}/projects/p/${id}` };
    },
  },
];
