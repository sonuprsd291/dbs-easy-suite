/** MCP tools: Projects. */
import * as overviewRoute from "@/app/api/projects/overview/route";
import * as projectsRoute from "@/app/api/projects/route";
import * as projectRoute from "@/app/api/projects/[id]/route";
import * as metaRoute from "@/app/api/projects/meta/route";
import * as tasksRoute from "@/app/api/projects/tasks/route";
import * as taskRoute from "@/app/api/projects/tasks/[taskId]/route";
import * as taskCommentsRoute from "@/app/api/projects/tasks/[taskId]/comments/route";
import * as timeRoute from "@/app/api/projects/[id]/time/route";
import { S, ToolError, byName, must, num, pick, str, today, top, userId, type Args, type Ctx, type Row, type Tool } from "./kit";

type Named = { id: string; name: string };
const meta = async (ctx: Ctx) => must(await ctx.call(metaRoute.GET, "/api/projects/meta")) as { stages: (Named & { done: boolean })[]; team: Named[]; templates: Named[] };
const projectUrl = (ctx: Ctx, id: unknown) => `${ctx.origin}/projects/p/${id}`;
const taskOut = (ctx: Ctx, t: Row, stages: Named[]) => ({
  ...pick(t, ["id", "title", "priority", "dueDate", "projectId", "projectName", "assigneeName", "completedAt", "commentCount", "minutes"]),
  ...(t.repeat && t.repeat !== "none" ? { repeat: t.repeat } : {}), stage: stages.find((s) => s.id === t.stage)?.name ?? t.stage,
  url: t.projectId ? `${projectUrl(ctx, t.projectId)}?task=${t.id}` : `${ctx.origin}/projects/tasks`,
});
const PRIORITY = { enum: ["low", "normal", "high", "urgent"] };
const STATUS = ["planning", "active", "on_hold", "completed", "cancelled"];
const REPEAT = "none, daily, weekdays, weekly, monthly, or days:1,3,5 for chosen weekdays (0 = Sunday)";

/** The task fields both create and update take. Only what was given is sent. */
async function taskBody(ctx: Ctx, a: Args) {
  const b: Row = {};
  const m = a.stage !== undefined || a.assignee !== undefined ? await meta(ctx) : null;
  if (a.title !== undefined) b.title = str(a.title);
  if (a.description !== undefined) b.description = str(a.description);
  if (a.stage !== undefined) b.stage = byName(m!.stages, str(a.stage), "stage").id;
  if (a.assignee !== undefined) b.assigneeId = userId(ctx, m!.team, str(a.assignee));
  if (a.priority !== undefined) b.priority = str(a.priority);
  if (a.due_date !== undefined) b.dueDate = str(a.due_date) || null;
  if (a.repeat !== undefined) b.repeat = str(a.repeat);
  return b;
}
const TASK_FIELDS = {
  description: S.str("Details"), stage: S.str("Stage name, e.g. To do, In progress, Done"), assignee: S.str("\"me\", \"unassigned\", or a teammate's name or id"),
  priority: S.str("Priority", PRIORITY), due_date: S.str("Due date YYYY-MM-DD"), repeat: S.str(REPEAT),
};
const PROJECT_FIELDS = {
  description: S.str("What it's about"), contact_id: S.str("The client's contact id (see search_contacts)"), client_name: S.str("Client name, when they aren't in Contacts"),
  billing_type: S.str("How it's billed", { enum: ["fixed", "retainer", "none"] }), start_date: S.str("YYYY-MM-DD"), due_date: S.str("YYYY-MM-DD"), lead: S.str("Who leads it: \"me\", or a teammate's name or id"),
};
async function projectBody(ctx: Ctx, a: Args) {
  const b: Row = {};
  for (const [from, to] of [["name", "name"], ["description", "description"], ["contact_id", "contactId"], ["client_name", "clientName"], ["billing_type", "billingType"], ["status", "status"]]) if (a[from] !== undefined) b[to] = str(a[from]);
  for (const [from, to] of [["start_date", "startDate"], ["due_date", "dueDate"]]) if (a[from] !== undefined) b[to] = str(a[from]) || null;
  if (a.lead !== undefined) b.ownerId = userId(ctx, (await meta(ctx)).team, str(a.lead));
  return b;
}

export const PROJECT_TOOLS: Tool[] = [
  {
    name: "projects_overview", title: "Projects overview", app: "projects", readOnly: true,
    description: "The person's project work at a glance: their overdue, today's and upcoming project tasks, hours logged this week, active projects and recent activity.",
    input: S.obj({}),
    run: async (ctx) => {
      const [o, m] = await Promise.all([ctx.call(overviewRoute.GET, "/api/projects/overview").then(must) as Promise<Record<string, Row[]> & Row>, meta(ctx)]);
      const tasks = (k: string) => (o[k] as Row[]).map((t) => taskOut(ctx, t, m.stages));
      return { ...pick(o, ["activeProjects", "retainers", "teamOverdue", "minutesWeek"]), myOverdue: tasks("myOverdue"), myToday: tasks("myToday"), myUpcoming: tasks("myUpcoming"),
        activity: (o.activity as Row[]).map((x) => pick(x, ["createdAt", "userName", "text", "taskTitle", "projectName"])) };
    },
  },
  {
    name: "list_projects", title: "List projects", app: "projects", readOnly: true,
    description: "Projects the person can see, with task progress, overdue tasks, time logged and due date.",
    input: S.obj({ status: S.str("open (default), all, or one status", { enum: ["open", "all", ...STATUS] }), query: S.str("Match the project or client name"), contact_id: S.str("Only this client's projects"), limit: S.limit(50, 200) }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(projectsRoute.GET, "/api/projects", { query: { status: str(a.status) || "open", q: str(a.query), contactId: str(a.contact_id) } })) as { projects: Row[] };
      const t = top(r.projects, a.limit, 50, 200);
      return { total: t.total, projects: t.rows.map((p) => ({ ...pick(p, ["id", "name", "clientName", "status", "billingType", "startDate", "dueDate", "ownerName", "taskCount", "doneCount", "overdueCount", "minutes"]), url: projectUrl(ctx, p.id) })) };
    },
  },
  {
    name: "get_project", title: "Get a project", app: "projects", readOnly: true,
    description: "One project with its client, tasks, recent time entries and activity.",
    input: S.obj({ project_id: S.str("The project's id") }, ["project_id"]),
    run: async (ctx, a) => {
      const id = str(a.project_id);
      const r = must(await ctx.call(projectRoute.GET, `/api/projects/${id}`, { params: { id } })) as { project: Row; client: Row | null; tasks: Row[]; time: Row[]; activity: Row[]; stages: Named[]; canManage: boolean };
      return { ...pick(r.project, ["id", "name", "description", "clientName", "status", "billingType", "startDate", "dueDate", "lastInvoicedOn", "completedAt"]), url: projectUrl(ctx, id), can_manage: r.canManage,
        client: r.client && pick(r.client, ["id", "name", "company", "phone", "email"]), stages: r.stages.map((s) => s.name),
        tasks: r.tasks.slice(0, 300).map((t) => taskOut(ctx, t, r.stages)), minutes_logged: r.time.reduce((s, x) => s + (Number(x.minutes) || 0), 0),
        time: r.time.slice(0, 50).map((x) => pick(x, ["date", "minutes", "userName", "taskTitle", "note"])), activity: r.activity.slice(0, 30).map((x) => pick(x, ["createdAt", "userName", "text", "taskTitle"])) };
    },
  },
  {
    name: "create_project", title: "Create a project", app: "projects", readOnly: false,
    description: "Start a project, optionally from a template that adds its tasks. The person leads it unless someone else is named.",
    input: S.obj({ name: S.str("Project name"), ...PROJECT_FIELDS, template: S.str("Template name or id") }, ["name"]),
    run: async (ctx, a) => {
      const body = await projectBody(ctx, a);
      if (body.ownerId === undefined) body.ownerId = ctx.user.id;
      if (str(a.template)) body.templateId = byName((await meta(ctx)).templates, str(a.template), "template").id;
      const p = must(await ctx.call(projectsRoute.POST, "/api/projects", { method: "POST", body })) as Row;
      return { created: true, id: p.id, name: p.name, url: projectUrl(ctx, p.id) };
    },
  },
  {
    name: "update_project", title: "Update a project", app: "projects", readOnly: false,
    description: "Change a project's details or status. Only the fields given are changed. For the project lead and managers.",
    input: S.obj({ project_id: S.str("The project's id"), name: S.str("New name"), status: S.str("New status", { enum: STATUS }), ...PROJECT_FIELDS }, ["project_id"]),
    run: async (ctx, a) => {
      const id = str(a.project_id), body = await projectBody(ctx, a);
      if (!Object.keys(body).length) throw new ToolError("Nothing to change");
      const p = must(await ctx.call(projectRoute.PATCH, `/api/projects/${id}`, { method: "PATCH", params: { id }, body })) as Row;
      return { updated: true, id: p.id, name: p.name, status: p.status, changed: Object.keys(body), url: projectUrl(ctx, id) };
    },
  },
  {
    name: "list_project_tasks", title: "List project tasks", app: "projects", readOnly: true,
    description: "Open tasks in Projects: the person's own by default, or everyone's that they can see. (CRM to-dos on leads are in list_tasks.) For one project's finished tasks too, use get_project.",
    input: S.obj({ mine_only: S.bool("Only tasks assigned to me (default true)"), project_id: S.str("Only this project's tasks (everyone's, unless mine_only is true)"), assignee: S.str("Only this teammate's tasks (name or id)"), overdue: S.bool("Only overdue tasks"), limit: S.limit(100, 300) }),
    run: async (ctx, a) => {
      const mine = a.mine_only ?? !(a.project_id || a.assignee);
      const r = must(await ctx.call(tasksRoute.GET, "/api/projects/tasks", { query: { mine: mine ? "1" : undefined } })) as { tasks: Row[]; stages: Named[] };
      const who = str(a.assignee) ? userId(ctx, (await meta(ctx)).team, str(a.assignee)) : undefined, day = today();
      const t = top(r.tasks.filter((x) => (!a.project_id || x.projectId === str(a.project_id)) && (who === undefined || (x.assigneeId ?? null) === who) && (!a.overdue || (!!x.dueDate && String(x.dueDate) < day))), a.limit, 100, 300);
      return { total: t.total, tasks: t.rows.map((x) => taskOut(ctx, x, r.stages)) };
    },
  },
  {
    name: "get_project_task", title: "Get a project task", app: "projects", readOnly: true,
    description: "One task in Projects with its description, checklist, comments and history.",
    input: S.obj({ task_id: S.str("The task's id") }, ["task_id"]),
    run: async (ctx, a) => {
      const id = str(a.task_id);
      const [r, m] = await Promise.all([ctx.call(taskRoute.GET, `/api/projects/tasks/${id}`, { params: { taskId: id } }).then(must) as Promise<{ task: Row; comments: Row[]; activity: Row[]; canEdit: boolean }>, meta(ctx)]);
      return { ...taskOut(ctx, r.task, m.stages), ...pick(r.task, ["description", "checklist", "remindAt", "createdByName", "createdAt"]), can_edit: r.canEdit,
        comments: r.comments.map((c) => ({ at: c.createdAt, by: c.userName, text: c.body })), activity: r.activity.slice(0, 30).map((x) => pick(x, ["createdAt", "userName", "text"])) };
    },
  },
  {
    name: "create_project_task", title: "Create a project task", app: "projects", readOnly: false,
    description: "Add a task in Projects, in a project or on its own (then it's the person's own unless someone is named). The assignee is notified. For a to-do on a CRM lead use create_task.",
    input: S.obj({ title: S.str("What to do"), project_id: S.str("The project it belongs to"), ...TASK_FIELDS, checklist: S.list({ type: "string" }, "Checklist steps") }, ["title"]),
    run: async (ctx, a) => {
      const body: Row = { ...(await taskBody(ctx, a)), projectId: str(a.project_id) || null };
      if (Array.isArray(a.checklist)) body.checklist = a.checklist.map((text) => ({ text: str(text), done: false }));
      const t = must(await ctx.call(tasksRoute.POST, "/api/projects/tasks", { method: "POST", body })) as Row;
      return { created: true, ...taskOut(ctx, t, (await meta(ctx)).stages) };
    },
  },
  {
    name: "update_project_task", title: "Update a project task", app: "projects", readOnly: false,
    description: "Change a task in Projects: move it to another stage (e.g. Done), reassign it, change its due date or priority, and/or add a comment. Only the fields given are changed.",
    input: S.obj({ task_id: S.str("The task's id"), title: S.str("New title"), ...TASK_FIELDS, comment: S.str("A comment to add") }, ["task_id"]),
    run: async (ctx, a) => {
      const id = str(a.task_id), body = await taskBody(ctx, a), comment = str(a.comment);
      if (!Object.keys(body).length && !comment) throw new ToolError("Nothing to change");
      if (Object.keys(body).length) must(await ctx.call(taskRoute.PATCH, `/api/projects/tasks/${id}`, { method: "PATCH", params: { taskId: id }, body }));
      if (comment) must(await ctx.call(taskCommentsRoute.POST, `/api/projects/tasks/${id}/comments`, { method: "POST", params: { taskId: id }, body: { body: comment } }));
      const r = must(await ctx.call(taskRoute.GET, `/api/projects/tasks/${id}`, { params: { taskId: id } })) as { task: Row };
      return { updated: true, changed: [...Object.keys(body), ...(comment ? ["comment"] : [])], ...taskOut(ctx, r.task, (await meta(ctx)).stages) };
    },
  },
  {
    name: "log_project_time", title: "Log time on a project", app: "projects", readOnly: false,
    description: "Record time the person spent on a project, optionally on one of its tasks.",
    input: S.obj({ project_id: S.str("The project's id"), minutes: S.int("Minutes spent", { minimum: 1, maximum: 1440 }), task_id: S.str("The task it was for"), date: S.str("YYYY-MM-DD (default today)"), note: S.str("What was done") }, ["project_id", "minutes"]),
    run: async (ctx, a) => {
      const id = str(a.project_id);
      const t = must(await ctx.call(timeRoute.POST, `/api/projects/${id}/time`, { method: "POST", params: { id }, body: { minutes: num(a.minutes), taskId: str(a.task_id) || undefined, date: str(a.date) || undefined, note: str(a.note) || undefined } })) as Row;
      return { logged: true, ...pick(t, ["id", "date", "minutes", "taskId", "note"]), url: projectUrl(ctx, id) };
    },
  },
];
