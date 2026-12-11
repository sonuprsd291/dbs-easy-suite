/**
 * MCP tools for the CRM's daily view and WhatsApp inbox, contacts, Projects, Accounts, Inventory, HR, Email and the industry packs (Repair Service, Private Label Plant).
 * Same rules as ./tools: every tool calls the suite's own route as the signed-in person, and is listed
 * only when its app (or pack) is on for this workspace and this person.
 */
import { errorOf, type CallResult } from "./call";
import type { Ctx, Tool } from "./tools";
import { ToolError } from "./tool-error";

import * as teamRoute from "@/app/api/team/route";
import * as projectsRoute from "@/app/api/projects/route";
import * as projectRoute from "@/app/api/projects/[id]/route";
import * as projectTasksRoute from "@/app/api/projects/tasks/route";
import * as projectTaskRoute from "@/app/api/projects/tasks/[taskId]/route";
import * as projectTimeRoute from "@/app/api/projects/[id]/time/route";
import * as projectsOverviewRoute from "@/app/api/projects/overview/route";
import * as projectsMetaRoute from "@/app/api/projects/meta/route";
import * as acDashboardRoute from "@/app/api/accounts/dashboard/route";
import * as acReportsRoute from "@/app/api/accounts/reports/route";
import * as acBillsRoute from "@/app/api/accounts/bills/route";
import * as acVendorsRoute from "@/app/api/accounts/vendors/route";
import * as invItemsRoute from "@/app/api/inventory/items/route";
import * as invItemRoute from "@/app/api/inventory/items/[id]/route";
import * as invReorderRoute from "@/app/api/inventory/reorder/route";
import * as invPurchasesRoute from "@/app/api/inventory/purchases/route";
import * as invLocationsRoute from "@/app/api/inventory/locations/route";
import * as hrTodayRoute from "@/app/api/hr/today/route";
import * as hrStaffRoute from "@/app/api/hr/staff/route";
import * as hrLeaveRoute from "@/app/api/hr/leave/route";
import * as hrLeaveOneRoute from "@/app/api/hr/leave/[id]/route";
import * as hrPayrollRoute from "@/app/api/hr/payroll/route";
import * as hrRegisterRoute from "@/app/api/hr/attendance/register/route";
import * as hrMeRoute from "@/app/api/hr/me/route";
import * as repairJobsRoute from "@/app/api/repair/jobs/route";
import * as repairJobRoute from "@/app/api/repair/jobs/[id]/route";
import * as repairSummaryRoute from "@/app/api/repair/summary/route";
import * as plantDashboardRoute from "@/app/api/bottling/dashboard/route";
import * as plantStockRoute from "@/app/api/bottling/stock/route";
import * as plantOrdersRoute from "@/app/api/bottling/orders/route";
import * as plantOrderRoute from "@/app/api/bottling/orders/[id]/route";
import * as plantRunsRoute from "@/app/api/bottling/runs/route";
import * as plantDispatchRoute from "@/app/api/bottling/dispatch/route";
import * as plantReportsRoute from "@/app/api/bottling/reports/route";
import { threads as emailThreads } from "@/lib/email-db";
import * as emailThreadsRoute from "@/app/api/email/threads/route";
import * as todayRoute from "@/app/api/today/route";
import * as waChatsRoute from "@/app/api/whatsapp/conversations/route";
import * as waChatRoute from "@/app/api/whatsapp/conversations/[id]/route";
import * as waNotesRoute from "@/app/api/whatsapp/conversations/[id]/notes/route";
import * as contactsRoute from "@/app/api/contacts/route";
import * as companiesRoute from "@/app/api/companies/route";
import * as invSuppliersRoute from "@/app/api/inventory/suppliers/route";
import * as emailThreadRoute from "@/app/api/email/threads/[id]/route";
import * as emailReplyRoute from "@/app/api/email/threads/[id]/reply/route";
import * as emailCampaignsRoute from "@/app/api/email/campaigns/route";

type Row = Record<string, unknown>;
const must = (r: CallResult) => { if (!r.ok) throw new ToolError(errorOf(r)); return r.data; };
const str = (v: unknown) => (typeof v === "string" ? v.trim() : v === undefined || v === null ? "" : String(v));
const num = (v: unknown) => (v === undefined || v === null || v === "" ? undefined : Number(v));
const lim = (v: unknown, def: number, max = 100) => Math.min(max, Math.max(1, num(v) ?? def));
const pick = (o: Row, keys: string[]) => Object.fromEntries(keys.filter((k) => o[k] !== undefined && o[k] !== null && o[k] !== "").map((k) => [k, o[k]]));
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const day = (v: unknown, what: string) => { const s = str(v); if (s && !isDay(s)) throw new ToolError(`${what} must be YYYY-MM-DD`); return s || undefined; };

/** Paise → rupees for every number in a report, except counts, days, rates and quantities. */
const NOT_MONEY = new Set(["late", "count", "days", "rate", "gstRate", "tdsRate", "qty", "level", "year", "pct", "number"]);
function rupeesDeep(v: unknown, key = ""): unknown {
  if (typeof v === "number") return NOT_MONEY.has(key) || /count|pct|days|qty/i.test(key) ? v : Math.round(v) / 100;
  if (Array.isArray(v)) return v.map((x) => rupeesDeep(x, key));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rupeesDeep(x, k)]));
  return v;
}
const rupees = (paise: unknown) => Math.round(Number(paise) || 0) / 100;

const S = {
  str: (description: string, extra: Row = {}) => ({ type: "string", description, ...extra }),
  num: (description: string, extra: Row = {}) => ({ type: "number", description, ...extra }),
  int: (description: string, extra: Row = {}) => ({ type: "integer", description, ...extra }),
  bool: (description: string) => ({ type: "boolean", description }),
  obj: (properties: Row, required: string[] = []) => ({ type: "object" as const, properties, ...(required.length ? { required } : {}), additionalProperties: false }),
};
const DATE = (what: string) => S.str(`${what}, YYYY-MM-DD`);

async function teamNames(ctx: Ctx) {
  const r = must(await ctx.call(teamRoute.GET, "/api/team")) as { id: string; name: string }[];
  return new Map(r.map((x) => [x.id, x.name]));
}

// ── Projects helpers ────────────────────────────────────────────────────
type PStage = { id: string; name: string; done: boolean };
async function projectsMeta(ctx: Ctx) { return must(await ctx.call(projectsMetaRoute.GET, "/api/projects/meta")) as { stages: PStage[]; team: { id: string; name: string }[] }; }
function projectPerson(ctx: Ctx, team: { id: string; name: string }[], v: string): string | null {
  if (!v || v === "none" || v === "unassigned") return null;
  if (v === "me") return ctx.user.id;
  const t = team.find((x) => x.id === v) ?? team.find((x) => x.name.toLowerCase() === v.toLowerCase()) ?? team.find((x) => x.name.toLowerCase().includes(v.toLowerCase()));
  if (!t) throw new ToolError(`No one in Projects called "${v}"`);
  return t.id;
}
const taskOut = (ctx: Ctx, t: Row) => ({
  ...pick(t, ["id", "title", "stage", "priority", "dueDate", "projectId", "projectName", "assigneeName", "completedAt"]),
  url: t.projectId ? `${ctx.origin}/projects/p/${t.projectId}?task=${t.id}` : `${ctx.origin}/projects/tasks?task=${t.id}`,
});
const projectOut = (ctx: Ctx, p: Row) => ({
  ...pick(p, ["id", "name", "clientName", "status", "billingType", "startDate", "dueDate", "ownerName", "taskCount", "doneCount", "overdueCount"]),
  hours: p.minutes !== undefined ? Math.round((Number(p.minutes) / 60) * 10) / 10 : undefined, url: `${ctx.origin}/projects/p/${p.id}`,
});

// ── Repair helpers ──────────────────────────────────────────────────────
const jobOut = (ctx: Ctx, j: Row) => ({
  ...pick(j, ["id", "code", "status", "deviceType", "brand", "model", "serial", "issue", "diagnosis", "technicianName", "estimate", "promisedAt", "urgent", "branch", "createdAt"]),
  customer: j.customer ?? null, invoice: j.invoice ? pick(j.invoice as Row, ["id", "number", "status", "total", "paid"]) : null,
  url: `${ctx.origin}/crm/repair/${j.id}`,
});

/** Match one record by id, exact name, then partial name. */
function matchOne(list: Row[], v: string, what: string): Row {
  const q = v.toLowerCase(), name = (x: Row) => String(x.name ?? "").toLowerCase();
  const hit = list.find((x) => x.id === v) ?? list.find((x) => name(x) === q);
  if (hit) return hit;
  const part = list.filter((x) => name(x).includes(q) || String(x.sku ?? "").toLowerCase() === q);
  if (part.length === 1) return part[0];
  if (!part.length) throw new ToolError(`No ${what} matches "${v}"`);
  throw new ToolError(`More than one ${what} matches "${v}": ${part.slice(0, 6).map((x) => x.name).join(", ")}. Be more specific or use the id.`);
}
const chatOut = (ctx: Ctx, c: Row) => ({
  ...pick(c, ["id", "name", "phone", "channel", "handle", "status", "lastMsgAt", "leadId"]), unread: Number(c.unread) || 0, optedOut: !!c.optedOut || undefined,
  lastMessage: c.lastMsg ? String(c.lastMsg).slice(0, 160) : undefined, lead: c.lead ? pick(c.lead as Row, ["id", "name", "company"]) : undefined, url: `${ctx.origin}/crm/inbox`,
});

export const APP_TOOLS: Tool[] = [
  // ── CRM: today and the WhatsApp inbox ────────────────────────────────
  {
    name: "today_briefing", title: "What needs attention today", app: "crm", readOnly: true,
    description: "The person's Today view: lead follow-ups due by end of today, tasks due, new leads nobody has replied to yet, unread chats, leads with no activity for a week, and (for managers) how many open leads have no owner.",
    input: S.obj({}),
    run: async (ctx) => {
      const r = must(await ctx.call(todayRoute.GET, "/api/today", { query: { tz: "330" } })) as Row;
      const lead = (l: Row) => ({ ...pick(l, ["id", "name", "company", "phone", "stage", "nextFollowUpAt", "createdAt", "idleSince"]), url: `${ctx.origin}/crm/leads/${l.id}` });
      return {
        followUpsDue: ((r.followUps as Row[]) ?? []).map(lead),
        tasksDue: ((r.tasks as Row[]) ?? []).map((t) => pick(t, ["id", "title", "dueAt", "leadId", "priority"])),
        newLeadsNotRepliedTo: ((r.untouched as Row[]) ?? []).map(lead),
        unreadChats: ((r.unread as Row[]) ?? []).map((c) => ({ ...pick(c, ["id", "name", "lastMsgAt", "leadId"]), lastMessage: String(c.lastMsg ?? "").slice(0, 160) })),
        idleLeads: { total: r.idleTotal, noActivityForDays: r.idleDays, leads: ((r.idle as Row[]) ?? []).map(lead) },
        unassignedOpenLeads: r.unassigned,
      };
    },
  },
  {
    name: "list_whatsapp_chats", title: "WhatsApp inbox", app: "crm", readOnly: true,
    description: "Chats in the team inbox (WhatsApp, and Instagram/Facebook where connected) the person can see, newest first: contact, last message, unread count, open/closed and the linked lead.",
    input: S.obj({
      filter: S.str("open (default), unread, closed or all", { enum: ["open", "unread", "closed", "all"] }),
      query: S.str("Text to match (name, phone, last message, lead)"), limit: S.int("Max results (default 30, max 100)", { minimum: 1, maximum: 100 }),
    }),
    run: async (ctx, a) => {
      const all = must(await ctx.call(waChatsRoute.GET, "/api/whatsapp/conversations")) as Row[];
      const f = str(a.filter) || "open", q = str(a.query).toLowerCase();
      const list = all.filter((c) => f === "all" || (f === "unread" ? Number(c.unread) > 0 : (c.status || "open") === f))
        .filter((c) => !q || [c.name, c.phone, c.lastMsg, (c.lead as Row | null)?.name, (c.lead as Row | null)?.company].some((x) => String(x ?? "").toLowerCase().includes(q)));
      return { total: list.length, unreadTotal: all.filter((c) => Number(c.unread) > 0).length, chats: list.slice(0, lim(a.limit, 30)).map((c) => chatOut(ctx, c)) };
    },
  },
  {
    name: "get_whatsapp_chat", title: "Read a chat", app: "crm", readOnly: true,
    description: "One chat's latest messages (oldest first: customer, team, auto-replies and the team's private notes) and the linked lead. Leaves the chat's unread state as it was. Whether a free-form reply is still allowed: WhatsApp allows one only within 24 hours of the customer's last message.",
    input: S.obj({ chat_id: S.str("The chat's id"), limit: S.int("How many recent messages (default 40, max 200)", { minimum: 1, maximum: 200 }) }, ["chat_id"]),
    run: async (ctx, a) => {
      const id = str(a.chat_id);
      const c = must(await ctx.call(waChatRoute.GET, `/api/whatsapp/conversations/${id}`, { params: { id }, query: { limit: String(lim(a.limit, 40, 200)), peek: "1" } })) as Row;
      const people = await teamNames(ctx);
      const last = c.lastInboundAt ? Date.parse(String(c.lastInboundAt)) : 0;
      return {
        ...chatOut(ctx, c), lead: c.lead ? { ...pick(c.lead as Row, ["id", "name", "company", "phone", "email"]), url: `${ctx.origin}/crm/leads/${(c.lead as Row).id}` } : null,
        replyWindowOpen: !!last && Date.now() - last < 24 * 3600e3, olderMessages: !!c.hasMore,
        messages: ((c.messages as Row[]) ?? []).map((m) => ({
          from: m.direction === "inbound" ? "customer" : m.direction === "note" ? `note by ${people.get(String(m.sentBy)) ?? "team"}` : m.sentBy === "auto" ? "auto-reply" : m.sentBy === "broadcast" ? "broadcast" : people.get(String(m.sentBy)) ?? "team",
          ...pick(m, ["type", "status", "createdAt", "error"]), text: m.body ? String(m.body).slice(0, 4000) : undefined,
        })),
      };
    },
  },
  {
    name: "add_whatsapp_note", title: "Add a private note to a chat", app: "crm", readOnly: false,
    description: "Adds a private team note inside a chat. The customer never sees it; nothing is sent on WhatsApp. \"@Name\" notifies that teammate.",
    input: S.obj({ chat_id: S.str("The chat's id"), text: S.str("The note") }, ["chat_id", "text"]),
    run: async (ctx, a) => {
      const id = str(a.chat_id);
      must(await ctx.call(waNotesRoute.POST, `/api/whatsapp/conversations/${id}/notes`, { method: "POST", params: { id }, body: { text: str(a.text) } }));
      return { added: true, chat_id: id, url: `${ctx.origin}/crm/inbox` };
    },
  },
  {
    name: "update_whatsapp_chat", title: "Close, reopen or link a chat", app: "crm", readOnly: false,
    description: "Close or reopen a chat, mark it read or unread, or link it to a CRM lead. Sends nothing to the customer.",
    input: S.obj({ chat_id: S.str("The chat's id"), status: S.str("open or closed", { enum: ["open", "closed"] }), unread: S.bool("true = mark unread, false = mark read"), lead_id: S.str("CRM lead to link") }, ["chat_id"]),
    run: async (ctx, a) => {
      const id = str(a.chat_id), body: Row = {};
      if (a.status !== undefined) body.status = str(a.status);
      if (typeof a.unread === "boolean") body.unread = a.unread;
      if (str(a.lead_id)) body.leadId = str(a.lead_id);
      if (!Object.keys(body).length) throw new ToolError("Nothing to change: give status, unread or lead_id");
      const c = must(await ctx.call(waChatRoute.PATCH, `/api/whatsapp/conversations/${id}`, { method: "PATCH", params: { id }, body })) as Row;
      return chatOut(ctx, c);
    },
  },

  // ── Contacts ──────────────────────────────────────────────────────────
  {
    name: "create_contact", title: "Add a person", app: null, readOnly: false,
    description: "Adds a person to Contacts. If someone with the same phone or email already exists, returns them instead of making a duplicate.",
    input: S.obj({ name: S.str("Full name"), phone: S.str("Phone, with country code if not Indian"), email: S.str("Email"), company: S.str("Company name"), notes: S.str("Notes"), labels: { type: "array", items: { type: "string" }, description: "Labels/tags" } }, ["name"]),
    run: async (ctx, a) => {
      const r = must(await ctx.call(contactsRoute.POST, "/api/contacts", { method: "POST", body: { name: str(a.name), phone: str(a.phone) || undefined, email: str(a.email) || undefined, company: str(a.company) || undefined, notes: str(a.notes) || undefined, labels: Array.isArray(a.labels) ? a.labels : undefined } })) as Row;
      const c = r.contact as Row;
      return { created: !r.existing, alreadyExisted: !!r.existing, ...pick(c, ["id", "name", "phone", "email", "leadCount"]), url: `${ctx.origin}/contacts/${c.id}` };
    },
  },
  {
    name: "create_company", title: "Add a company", app: null, readOnly: false,
    description: "Adds a company to Contacts. If one with the same name already exists, returns it instead of making a duplicate.",
    input: S.obj({ name: S.str("Company name"), website: S.str("Website"), phone: S.str("Phone"), email: S.str("Email"), notes: S.str("Notes"), labels: { type: "array", items: { type: "string" }, description: "Labels/tags" } }, ["name"]),
    run: async (ctx, a) => {
      const r = must(await ctx.call(companiesRoute.POST, "/api/companies", { method: "POST", body: { name: str(a.name), website: str(a.website) || undefined, phone: str(a.phone) || undefined, email: str(a.email) || undefined, notes: str(a.notes) || undefined, labels: Array.isArray(a.labels) ? a.labels : undefined } })) as Row;
      const c = r.company as Row;
      return { created: !r.existing, alreadyExisted: !!r.existing, ...pick(c, ["id", "name", "website", "phone", "email"]), url: `${ctx.origin}/contacts/companies/${c.id}` };
    },
  },

  // ── Projects ──────────────────────────────────────────────────────────
  {
    name: "projects_overview", title: "Projects overview", app: "projects", readOnly: true,
    description: "My work in Projects: my overdue, today's and upcoming tasks, team overdue count, hours logged this week and open projects.",
    input: S.obj({}),
    run: async (ctx) => {
      const o = must(await ctx.call(projectsOverviewRoute.GET, "/api/projects/overview")) as Row;
      const tasks = (k: string) => ((o[k] as Row[]) ?? []).map((t) => taskOut(ctx, t));
      return { activeProjects: o.activeProjects, retainers: o.retainers, teamOverdue: o.teamOverdue, hoursThisWeek: Math.round((Number(o.minutesWeek) || 0) / 6) / 10,
        myOverdue: tasks("myOverdue"), myToday: tasks("myToday"), myUpcoming: tasks("myUpcoming"), projects: ((o.projects as Row[]) ?? []).map((p) => projectOut(ctx, p)) };
    },
  },
  {
    name: "search_projects", title: "Search projects", app: "projects", readOnly: true,
    description: "Projects the person can see, with task progress and hours. Filter by status or text (name or client).",
    input: S.obj({
      status: S.str("open (default: planning, active, on hold), all, planning, active, on_hold, completed or cancelled"),
      query: S.str("Text to match in the project or client name"),
      limit: S.int("Max results (default 25, max 100)", { minimum: 1, maximum: 100 }),
    }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(projectsRoute.GET, "/api/projects", { query: { status: str(a.status) || "open", q: str(a.query) || undefined } })) as { projects: Row[] };
      return { total: r.projects.length, projects: r.projects.slice(0, lim(a.limit, 25)).map((p) => projectOut(ctx, p)) };
    },
  },
  {
    name: "get_project", title: "Get a project", app: "projects", readOnly: true,
    description: "One project: details, client, its tasks by stage, time logged and recent activity.",
    input: S.obj({ project_id: S.str("The project's id") }, ["project_id"]),
    run: async (ctx, a) => {
      const id = str(a.project_id);
      const r = must(await ctx.call(projectRoute.GET, `/api/projects/${id}`, { params: { id } })) as Row;
      const p = r.project as Row, time = (r.time as Row[]) ?? [];
      return {
        ...projectOut(ctx, p), ...pick(p, ["description", "members", "lastInvoicedOn", "completedAt"]),
        client: r.client ? pick(r.client as Row, ["name", "company", "phone", "email"]) : null,
        stages: ((r.stages as PStage[]) ?? []).map((s) => s.name),
        tasks: ((r.tasks as Row[]) ?? []).slice(0, 200).map((t) => taskOut(ctx, t)),
        hoursLogged: Math.round(time.reduce((s, t) => s + (Number(t.minutes) || 0), 0) / 6) / 10,
        recentActivity: ((r.activity as Row[]) ?? []).slice(0, 15).map((x) => pick(x, ["at", "createdAt", "userName", "text", "kind"])),
      };
    },
  },
  {
    name: "list_project_tasks", title: "List project tasks", app: "projects", readOnly: true,
    description: "Open Projects tasks: mine by default, or every open task the person can see.",
    input: S.obj({ mine_only: S.bool("Only tasks assigned to me (default true)"), limit: S.int("Max results (default 50, max 200)", { minimum: 1, maximum: 200 }) }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(projectTasksRoute.GET, "/api/projects/tasks", { query: { mine: a.mine_only === false ? undefined : "1" } })) as { tasks: Row[] };
      return { total: r.tasks.length, tasks: r.tasks.slice(0, lim(a.limit, 50, 200)).map((t) => taskOut(ctx, t)) };
    },
  },
  {
    name: "create_project_task", title: "Create a project task", app: "projects", readOnly: false,
    description: "Add a task in a project (or on its own). The assignee is notified.",
    input: S.obj({
      title: S.str("What to do"), project_id: S.str("The project it belongs to (leave out for a task on its own)"),
      assignee: S.str("\"me\", or a teammate's name or id (default: me when not in a project)"),
      due_date: DATE("Due date"), priority: S.str("low, normal, high or urgent", { enum: ["low", "normal", "high", "urgent"] }),
      description: S.str("Details"),
    }, ["title"]),
    run: async (ctx, a) => {
      const body: Row = { title: str(a.title), projectId: str(a.project_id) || undefined, dueDate: day(a.due_date, "due_date"), priority: str(a.priority) || undefined, description: str(a.description) || undefined };
      if (str(a.assignee)) body.assigneeId = projectPerson(ctx, (await projectsMeta(ctx)).team, str(a.assignee));
      const t = must(await ctx.call(projectTasksRoute.POST, "/api/projects/tasks", { method: "POST", body })) as Row;
      return { created: true, ...taskOut(ctx, t) };
    },
  },
  {
    name: "update_project_task", title: "Update a project task", app: "projects", readOnly: false,
    description: "Change a Projects task: move it to a stage (e.g. Done), reassign, set due date or priority. Only the fields given change.",
    input: S.obj({
      task_id: S.str("The task's id"), stage: S.str("Stage name or id (e.g. \"Done\")"), done: S.bool("true moves it to the done stage"),
      assignee: S.str("\"me\", \"unassigned\", or a teammate's name or id"), due_date: S.str("Due date YYYY-MM-DD, or \"\" to clear"),
      priority: S.str("low, normal, high or urgent", { enum: ["low", "normal", "high", "urgent"] }), title: S.str("New title"),
    }, ["task_id"]),
    run: async (ctx, a) => {
      const id = str(a.task_id), body: Row = {};
      const needMeta = str(a.stage) || a.done !== undefined || a.assignee !== undefined;
      const meta = needMeta ? await projectsMeta(ctx) : null;
      if (str(a.stage)) {
        const s = meta!.stages.find((x) => x.id === str(a.stage) || x.name.toLowerCase() === str(a.stage).toLowerCase());
        if (!s) throw new ToolError(`Unknown stage "${str(a.stage)}". Stages: ${meta!.stages.map((x) => x.name).join(", ")}`);
        body.stage = s.id;
      } else if (a.done !== undefined) body.stage = (a.done ? meta!.stages.find((s) => s.done) : meta!.stages.find((s) => !s.done))?.id;
      if (a.assignee !== undefined) body.assigneeId = projectPerson(ctx, meta!.team, str(a.assignee));
      if (a.due_date !== undefined) body.dueDate = day(a.due_date, "due_date") ?? null;
      if (str(a.priority)) body.priority = str(a.priority);
      if (str(a.title)) body.title = str(a.title);
      if (!Object.keys(body).length) throw new ToolError("Nothing to change");
      const r = must(await ctx.call(projectTaskRoute.PATCH, `/api/projects/tasks/${id}`, { method: "PATCH", params: { taskId: id }, body })) as { task: Row };
      return { updated: true, changed: Object.keys(body), ...taskOut(ctx, r.task) };
    },
  },
  {
    name: "log_time", title: "Log time on a project", app: "projects", readOnly: false,
    description: "Record time I spent on a project (optionally on one of its tasks).",
    input: S.obj({
      project_id: S.str("The project's id"), minutes: S.int("Minutes worked (1 to 1440)", { minimum: 1, maximum: 1440 }),
      date: DATE("Day worked (default today)"), task_id: S.str("The task in that project"), note: S.str("What was done"),
    }, ["project_id", "minutes"]),
    run: async (ctx, a) => {
      const id = str(a.project_id);
      const log = must(await ctx.call(projectTimeRoute.POST, `/api/projects/${id}/time`, { method: "POST", params: { id },
        body: { minutes: num(a.minutes), date: day(a.date, "date"), taskId: str(a.task_id) || undefined, note: str(a.note) || undefined } })) as Row;
      return { logged: true, ...pick(log, ["id", "minutes", "date", "taskId", "note"]), url: `${ctx.origin}/projects/p/${id}` };
    },
  },

  // ── Accounts ──────────────────────────────────────────────────────────
  {
    name: "accounts_overview", title: "Accounts overview", app: "accounts", readOnly: true,
    description: "Financial snapshot this financial year (rupees): bank and cash balances, receivables and payables by age, income, expenses, profit, top expenses, GST and TDS due, and month-by-month cash.",
    input: S.obj({}),
    run: async (ctx) => rupeesDeep(must(await ctx.call(acDashboardRoute.GET, "/api/accounts/dashboard"))),
  },
  {
    name: "accounts_report", title: "Accounting report", app: "accounts", readOnly: true,
    description: "A books report in rupees. pl = profit & loss, bs = balance sheet, tb = trial balance, cf = cash flow, ar = receivables ageing, aging = payables ageing, customers / vendors = who owes / is owed, purchases = purchases summary. Defaults to this financial year up to today.",
    input: S.obj({
      type: S.str("Report", { enum: ["pl", "bs", "tb", "cf", "ar", "aging", "customers", "vendors", "purchases"] }),
      from: DATE("Start date"), to: DATE("End date"), as_of: DATE("Balance date (bs, tb, ageing, customers, vendors)"),
    }, ["type"]),
    run: async (ctx, a) => rupeesDeep(must(await ctx.call(acReportsRoute.GET, "/api/accounts/reports", { query: { type: str(a.type), from: day(a.from, "from"), to: day(a.to, "to"), asOf: day(a.as_of, "as_of") } }))),
  },
  {
    name: "list_bills", title: "List bills and expenses", app: "accounts", readOnly: true,
    description: "Vendor bills and expenses (rupees), newest first. Filter by kind, status, vendor, dates or text.",
    input: S.obj({
      kind: S.str("bill or expense", { enum: ["bill", "expense"] }), status: S.str("open, partial, paid or void"),
      vendor_id: S.str("Only this vendor"), from: DATE("From"), to: DATE("To"), query: S.str("Bill number, vendor or note"),
      limit: S.int("Max results (default 25, max 100)", { minimum: 1, maximum: 100 }),
    }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(acBillsRoute.GET, "/api/accounts/bills", { query: { kind: str(a.kind) || undefined, status: str(a.status) || undefined, vendorId: str(a.vendor_id) || undefined, from: day(a.from, "from"), to: day(a.to, "to"), q: str(a.query) || undefined } })) as { bills: Row[] };
      return { total: r.bills.length, bills: r.bills.slice(0, lim(a.limit, 25)).map((b) => ({
        ...pick(b, ["id", "kind", "number", "billNo", "vendorName", "date", "dueDate", "status", "overdue"]),
        total_rupees: rupees(b.total), paid_rupees: rupees(b.paid), due_rupees: rupees((Number(b.total) || 0) - (Number(b.paid) || 0)), url: `${ctx.origin}/accounts/bills` })) };
    },
  },
  {
    name: "search_vendors", title: "Search vendors", app: "accounts", readOnly: true,
    description: "Suppliers and vendors in Accounts.",
    input: S.obj({ query: S.str("Text to match") }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(acVendorsRoute.GET, "/api/accounts/vendors", { query: { q: str(a.query) || undefined } })) as { vendors: Row[] };
      return r.vendors.slice(0, 100).map((v) => pick(v, ["id", "name", "gstin", "pan", "phone", "email", "state", "tdsSection"]));
    },
  },

  // ── Inventory ─────────────────────────────────────────────────────────
  {
    name: "search_items", title: "Search stock items", app: "inventory", readOnly: true,
    description: "Items with stock on hand (total and per location), reorder level and whether they're low. Prices in rupees (cost only for those allowed to see it).",
    input: S.obj({ query: S.str("Name, SKU or barcode"), low_only: S.bool("Only items at or below their reorder level"), include_untracked: S.bool("Also items whose stock isn't tracked"), limit: S.int("Max results (default 50, max 200)", { minimum: 1, maximum: 200 }) }),
    run: async (ctx, a) => {
      const [r, l] = await Promise.all([
        ctx.call(invItemsRoute.GET, "/api/inventory/items", { query: { q: str(a.query) || undefined, all: a.include_untracked ? "1" : undefined } }).then(must) as Promise<{ items: Row[]; onOrder: Record<string, number> }>,
        ctx.call(invLocationsRoute.GET, "/api/inventory/locations").then(must) as Promise<{ locations: Row[] }>,
      ]);
      const loc = new Map(l.locations.map((x) => [String(x.id), String(x.name)]));
      const list = a.low_only ? r.items.filter((i) => i.low) : r.items;
      return { total: list.length, items: list.slice(0, lim(a.limit, 50, 200)).map((i) => ({
        ...pick(i, ["id", "name", "sku", "unit", "category", "qty", "reorderLevel", "low"]),
        byLocation: Object.fromEntries(Object.entries((i.byLocation as Record<string, number>) ?? {}).map(([k, q]) => [loc.get(k) ?? k, q])),
        onOrder: r.onOrder?.[String(i.id)] || undefined, rate_rupees: rupees(i.rate), cost_rupees: rupees(i.costRate) || undefined, stockValue_rupees: rupees(i.value) || undefined,
        url: `${ctx.origin}/inventory/items/${i.id}` })) };
    },
  },
  {
    name: "get_item", title: "Get a stock item", app: "inventory", readOnly: true,
    description: "One item: stock per location, recent stock movements and open purchase orders.",
    input: S.obj({ item_id: S.str("The item's id") }, ["item_id"]),
    run: async (ctx, a) => {
      const id = str(a.item_id);
      const r = must(await ctx.call(invItemRoute.GET, `/api/inventory/items/${id}`, { params: { id } })) as Row;
      const it = r.item as Row;
      return { ...pick(it, ["id", "name", "description", "sku", "hsn", "unit", "category", "barcode", "gstRate", "qty", "reorderLevel", "low", "byLocation"]),
        rate_rupees: rupees(it.rate), onOrder: r.onOrder,
        recentMoves: ((r.moves as Row[]) ?? []).slice(0, 25).map((m) => pick(m, ["date", "kind", "qty", "balance", "locationName", "note", "refType", "batchNo", "userName"])),
        openOrders: ((r.orders as Row[]) ?? []).map((o) => pick(o, ["id", "ref", "status", "vendorName", "date", "expectedDate"])),
        url: `${ctx.origin}/inventory/items/${id}` };
    },
  },
  {
    name: "reorder_list", title: "What to reorder", app: "inventory", readOnly: true,
    description: "Items at or below their reorder level with a suggested order quantity and supplier.",
    input: S.obj({}),
    run: async (ctx) => {
      const r = must(await ctx.call(invReorderRoute.GET, "/api/inventory/reorder")) as { items: Row[] };
      return r.items.map((x) => ({ ...pick(x, ["id", "name", "sku", "unit", "qty", "reorderLevel", "onOrder", "suggest", "supplierName"]), cost_rupees: rupees(x.costRate) || undefined }));
    },
  },
  {
    name: "list_purchase_orders", title: "List purchase orders", app: "inventory", readOnly: true,
    description: "Purchase orders to suppliers, newest first. Filter by status or text.",
    input: S.obj({ status: S.str("draft, pending, ordered, partial, received, closed or cancelled"), query: S.str("PO number or supplier"), limit: S.int("Max results (default 25, max 100)", { minimum: 1, maximum: 100 }) }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(invPurchasesRoute.GET, "/api/inventory/purchases", { query: { status: str(a.status) || undefined, q: str(a.query) || undefined } })) as { orders: Row[]; counts: Row };
      return { counts: r.counts, orders: r.orders.slice(0, lim(a.limit, 25)).map((o) => ({ ...pick(o, ["id", "ref", "status", "vendorName", "date", "expectedDate", "locationName", "overdue"]), total_rupees: o.total !== undefined ? rupees(o.total) : undefined, url: `${ctx.origin}/inventory/purchases/${o.id}` })) };
    },
  },

  {
    name: "create_purchase_order", title: "Draft a purchase order", app: "inventory", readOnly: false,
    description: "Drafts a purchase order to a supplier (status draft: not sent, not approved, no stock or accounts entries). Items by name, SKU or id; price defaults to the item's cost and GST to the item's rate. Review and send it in Inventory → Purchases. Tip: reorder_list suggests what and how much to order.",
    input: S.obj({
      supplier: S.str("Supplier name or id (see search_vendors or the Inventory suppliers)"),
      lines: { type: "array", minItems: 1, maxItems: 100, description: "What to order", items: S.obj({ item: S.str("Item name, SKU or id"), qty: S.num("Quantity", { exclusiveMinimum: 0 }), rate_rupees: S.num("Price per unit before GST, in rupees (default: the item's cost)", { minimum: 0 }) }, ["item", "qty"]) },
      location: S.str("Where the goods will arrive (default: the main location)"), expected_date: DATE("Expected delivery"), notes: S.str("Notes for the order"),
    }, ["supplier", "lines"]),
    run: async (ctx, a) => {
      const lines = Array.isArray(a.lines) ? (a.lines as Row[]) : [];
      if (!lines.length) throw new ToolError("Add at least one item");
      const [sup, locs] = await Promise.all([
        ctx.call(invSuppliersRoute.GET, "/api/inventory/suppliers").then(must) as Promise<{ suppliers: Row[] }>,
        ctx.call(invLocationsRoute.GET, "/api/inventory/locations").then(must) as Promise<{ locations: Row[] }>,
      ]);
      const vendor = matchOne(sup.suppliers, str(a.supplier), "supplier");
      const loc = str(a.location) ? matchOne(locs.locations, str(a.location), "location") : locs.locations.find((l) => l.isDefault) ?? locs.locations[0];
      if (!loc) throw new ToolError("Add a stock location in Inventory first");
      const out: Row[] = [];
      for (const l of lines) {
        const found = must(await ctx.call(invItemsRoute.GET, "/api/inventory/items", { query: { q: str(l.item) } })) as { items: Row[] };
        let list = found.items;
        if (!list.some((x) => x.id === str(l.item))) { const all = must(await ctx.call(invItemsRoute.GET, "/api/inventory/items")) as { items: Row[] }; if (all.items.some((x) => x.id === str(l.item))) list = all.items; }
        const it = matchOne(list, str(l.item), "stock item");
        out.push({ itemId: it.id, qty: Number(l.qty), ...(l.rate_rupees !== undefined ? { rate: Math.round(Number(l.rate_rupees) * 100) } : {}) });
      }
      const po = must(await ctx.call(invPurchasesRoute.POST, "/api/inventory/purchases", { method: "POST", body: { vendorId: vendor.id, locationId: loc.id, expectedDate: day(a.expected_date, "expected_date"), notes: str(a.notes) || undefined, lines: out, status: "draft" } })) as Row;
      return { ...pick(po, ["id", "ref", "status", "vendorName", "date", "expectedDate"]), location: loc.name, total_rupees: rupees(po.total),
        lines: ((po.lines as Row[]) ?? []).map((x) => ({ ...pick(x, ["name", "unit", "qty", "gstRate"]), rate_rupees: rupees(x.rate) })), url: `${ctx.origin}/inventory/purchases` };
    },
  },

  // ── HR ────────────────────────────────────────────────────────────────
  {
    name: "attendance_today", title: "Attendance board", app: "hr", readOnly: true,
    description: "HR managers: who is in, late, on leave, absent or not in yet for a day (default today), leave requests waiting for a decision, and the coming week's birthdays, work anniversaries and leave.",
    input: S.obj({ date: DATE("Day (default today, India time)") }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(hrTodayRoute.GET, "/api/hr/today", { query: { date: day(a.date, "date") } })) as Row;
      return { date: r.date, counts: r.counts,
        staff: ((r.rows as Row[]) ?? []).map((x) => pick(x, ["id", "name", "designation", "state", "inAt", "outAt", "lateMins", "workMins", "shift", "leaveName", "offName"])),
        pendingLeave: ((r.pending as Row[]) ?? []).map((l) => pick(l, ["id", "name", "typeName", "fromDate", "toDate", "half", "days", "reason"])),
        comingUp: r.coming ?? [] };
    },
  },
  {
    name: "attendance_register", title: "Monthly attendance register", app: "hr", readOnly: true,
    description: "HR managers: a month's attendance register (muster roll): each person's day codes (P present, HD half day, A absent, L paid leave, LOP unpaid leave, WO weekly off, H holiday) and totals: present, half days, absent, paid and unpaid leave, paid days, late days, hours and overtime.",
    input: S.obj({ month: S.str("Month as YYYY-MM"), query: S.str("Only people whose name or code matches") }, ["month"]),
    run: async (ctx, a) => {
      const m = str(a.month);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new ToolError("month must be YYYY-MM");
      const r = must(await ctx.call(hrRegisterRoute.GET, "/api/hr/attendance/register", { query: { month: m } })) as Row;
      const q = str(a.query).toLowerCase();
      const rows = ((r.rows as Row[]) ?? []).filter((x) => !q || [x.name, x.code].some((v) => String(v ?? "").toLowerCase().includes(q)));
      const hrs = (n: unknown) => Math.round((Number(n) || 0) / 6) / 10;
      return { month: r.month, inProgress: r.inProgress, holidays: r.holidays,
        staff: rows.map((x) => { const t = (x.totals ?? {}) as Row; const { workMins, otMins, ...rest } = t;
          return { ...pick(x, ["id", "code", "name", "designation", "status"]), days: x.days, totals: { ...rest, hoursWorked: hrs(workMins), overtimeHours: hrs(otMins) } }; }) };
    },
  },
  {
    name: "list_staff", title: "List staff", app: "hr", readOnly: true,
    description: "HR managers: everyone on staff with designation, department, today's attendance state and monthly gross salary (rupees).",
    input: S.obj({ query: S.str("Name, code, designation or department") }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(hrStaffRoute.GET, "/api/hr/staff")) as { staff: Row[] };
      const q = str(a.query).toLowerCase();
      const list = q ? r.staff.filter((e) => ["name", "code", "designation", "department"].some((k) => String(e[k] ?? "").toLowerCase().includes(q))) : r.staff;
      return list.map((e) => ({ ...pick(e, ["id", "code", "name", "designation", "department", "status", "joinedOn", "today"]), monthly_rupees: rupees(e.monthly) }));
    },
  },
  {
    name: "list_leave", title: "List leave", app: "hr", readOnly: true,
    description: "Leave requests: everyone's for HR managers, my own otherwise.",
    input: S.obj({ status: S.str("pending, approved, rejected or cancelled", { enum: ["pending", "approved", "rejected", "cancelled"] }) }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(hrLeaveRoute.GET, "/api/hr/leave", { query: { status: str(a.status) || undefined } })) as { leaves: Row[] };
      return r.leaves.slice(0, 200).map((l) => pick(l, ["id", "name", "typeName", "fromDate", "toDate", "half", "days", "status", "reason"]));
    },
  },
  {
    name: "decide_leave", title: "Approve or reject leave", app: "hr", readOnly: false,
    description: "HR managers approve or reject a leave request; anyone can cancel their own pending request. The person is notified.",
    input: S.obj({ leave_id: S.str("The leave request's id"), decision: S.str("approved, rejected or cancelled", { enum: ["approved", "rejected", "cancelled"] }) }, ["leave_id", "decision"]),
    run: async (ctx, a) => {
      const id = str(a.leave_id);
      const r = must(await ctx.call(hrLeaveOneRoute.PATCH, `/api/hr/leave/${id}`, { method: "PATCH", params: { id }, body: { status: str(a.decision) } })) as { leave: Row };
      return { done: true, ...pick(r.leave, ["id", "status", "fromDate", "toDate"]) };
    },
  },
  {
    name: "my_hr", title: "My attendance and leave", app: "hr", readOnly: true,
    description: "My own HR: today's punch-in, this month's attendance, leave balance and payslips.",
    input: S.obj({}),
    run: async (ctx) => {
      const r = must(await ctx.call(hrMeRoute.GET, "/api/hr/me")) as Row;
      if (!r.linked) return { linked: false, note: "This login isn't linked to a staff record in HR" };
      return rupeesDeep(Object.fromEntries(Object.entries(r).filter(([k]) => !/photo|selfie/i.test(k))));
    },
  },
  {
    name: "list_payroll", title: "Payroll runs", app: "hr", readOnly: true,
    description: "HR managers: monthly payroll runs with status and totals (rupees).",
    input: S.obj({}),
    run: async (ctx) => {
      const r = must(await ctx.call(hrPayrollRoute.GET, "/api/hr/payroll")) as { runs: Row[] };
      return r.runs.map((x) => { const t = (x.totals ?? {}) as Record<string, number>; return { ...pick(x, ["id", "month", "status", "finalisedAt", "paidAt"]), staff: t.staff,
        totals_rupees: Object.fromEntries(Object.entries(t).filter(([k]) => k !== "staff").map(([k, v]) => [k, rupees(v)])) }; });
    },
  },

  // ── Repair Service pack ───────────────────────────────────────────────
  {
    name: "repair_summary", title: "Repair jobs summary", app: "repair", readOnly: true,
    description: "Counts of repair jobs by status and what needs attention, limited to what the person can see.",
    input: S.obj({}),
    run: async (ctx) => must(await ctx.call(repairSummaryRoute.GET, "/api/repair/summary")),
  },
  {
    name: "search_repair_jobs", title: "Search repair jobs", app: "repair", readOnly: true,
    description: "Repair jobs (devices booked in), newest first. Filter by status, technician, lead or text (job code, device, serial, issue, customer). Amounts in rupees.",
    input: S.obj({
      status: S.str("open (default), all, or a status id such as received, diagnosing, approval, parts, repair, ready, paid, out, delivered, cancelled"),
      technician: S.str("\"me\" or a technician's user id"), lead_id: S.str("Only this lead's devices"), query: S.str("Text to match"),
      limit: S.int("Max results (default 25, max 100)", { minimum: 1, maximum: 100 }),
    }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(repairJobsRoute.GET, "/api/repair/jobs", { query: { status: str(a.status) || undefined, tech: str(a.technician) || undefined, leadId: str(a.lead_id) || undefined, q: str(a.query) || undefined } })) as { jobs: Row[]; technicians?: Row[] };
      return { total: r.jobs.length, jobs: r.jobs.slice(0, lim(a.limit, 25)).map((j) => jobOut(ctx, j)), technicians: (r.technicians ?? []).map((t) => pick(t, ["id", "name"])) };
    },
  },
  {
    name: "get_repair_job", title: "Get a repair job", app: "repair", readOnly: true,
    description: "One repair job: device, issue, diagnosis, parts, estimate, technician, customer and invoice.",
    input: S.obj({ job_id: S.str("The job's id") }, ["job_id"]),
    run: async (ctx, a) => {
      const id = str(a.job_id);
      const r = must(await ctx.call(repairJobRoute.GET, `/api/repair/jobs/${id}`, { params: { id } })) as { job: Row };
      return { ...jobOut(ctx, r.job), ...pick(r.job, ["accessories", "condition", "warranty", "warrantyDays", "work", "serviceType", "slotDate", "slot", "diagCharge", "paymentMode", "leadId", "deliveredAt"]),
        parts: ((r.job.parts as Row[]) ?? []).map((p) => ({ ...pick(p, ["kind", "name", "qty", "rate"]), warrantyDays: p.warrantyDays || undefined })) };
    },
  },
  {
    name: "update_repair_job", title: "Update a repair job", app: "repair", readOnly: false,
    description: "Change a repair job: status, technician, diagnosis, work done, estimate (rupees) or promised date. Status changes can message the customer on WhatsApp, as in the app.",
    input: S.obj({
      job_id: S.str("The job's id"), status: S.str("New status id (e.g. diagnosing, approval, parts, repair, ready, delivered)"),
      technician_id: S.str("Technician's user id, or \"\" to unassign"), diagnosis: S.str("What's wrong"), work: S.str("Work done"),
      estimate_rupees: S.num("Estimate in rupees"), promised_at: S.str("Promised ready time, ISO date-time"),
    }, ["job_id"]),
    run: async (ctx, a) => {
      const id = str(a.job_id), body: Row = {};
      if (str(a.status)) body.status = str(a.status);
      if (a.technician_id !== undefined) body.technicianId = str(a.technician_id) || null;
      if (a.diagnosis !== undefined) body.diagnosis = str(a.diagnosis);
      if (a.work !== undefined) body.work = str(a.work);
      if (a.estimate_rupees !== undefined) body.estimate = num(a.estimate_rupees);
      if (a.promised_at !== undefined) body.promisedAt = str(a.promised_at) || null;
      if (!Object.keys(body).length) throw new ToolError("Nothing to change");
      const j = must(await ctx.call(repairJobRoute.PATCH, `/api/repair/jobs/${id}`, { method: "PATCH", params: { id }, body })) as Row;
      return { updated: true, changed: Object.keys(body), ...jobOut(ctx, j) };
    },
  },

  // ── Private Label Plant pack ──────────────────────────────────────────
  {
    name: "plant_dashboard", title: "Plant dashboard", app: "bottling", readOnly: true,
    description: "Private label plant for a period (default this month): bottles filled, boxes, wastage %, finished-goods boxes, dispatched, open orders with pending bottles, raw material balances with low/out badges, and production runs waiting for approval.",
    input: S.obj({ plant: S.str("Plant (location) id; default all plants the person can see"), from: DATE("From"), to: DATE("To") }),
    run: async (ctx, a) => {
      const d = must(await ctx.call(plantDashboardRoute.GET, "/api/bottling/dashboard", { query: { plant: str(a.plant) || undefined, from: day(a.from, "from"), to: day(a.to, "to") } })) as Row;
      const blocks = (d.blocks as Record<string, Row[]>) ?? {};
      return { plants: ((d.plants as Row[]) ?? []).map((p) => pick(p, ["id", "name"])), from: d.from, to: d.to, kpi: d.kpi, pendingApproval: d.pending,
        materialsNeedingAttention: Object.values(blocks).flat().filter((m) => m.badge !== "ok").map((m) => pick(m, ["name", "plant", "balance", "reserved", "free", "cover", "badge", "reorder"])),
        finishedGoods: d.fg, openOrders: d.tracker };
    },
  },
  {
    name: "plant_stock", title: "Plant stock", app: "bottling", readOnly: true,
    description: "Plant stock: raw materials (sleeves, caps, boxes, other) per plant, finished goods by batch, loose bottles, and stock movements for a period.",
    input: S.obj({ plant: S.str("Plant (location) id"), item_id: S.str("Only this item's movements"), from: DATE("Movements from"), to: DATE("Movements to") }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(plantStockRoute.GET, "/api/bottling/stock", { query: { plant: str(a.plant) || undefined, item: str(a.item_id) || undefined, from: day(a.from, "from"), to: day(a.to, "to") } })) as Row;
      return { ...pick(r, ["blocks", "fg", "batches", "loose"]), moves: ((r.moves as Row[]) ?? []).slice(0, 100) };
    },
  },
  {
    name: "list_plant_orders", title: "List plant orders", app: "bottling", readOnly: true,
    description: "Client orders at the plant with progress (ordered, packed, dispatched boxes, pending bottles, late) and whether material is ready.",
    input: S.obj({ status: S.str("open (not closed or cancelled), draft, confirmed, ready, production, packed, part_dispatched, dispatched, closed or cancelled"), limit: S.int("Max results (default 50, max 200)", { minimum: 1, maximum: 200 }) }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(plantOrdersRoute.GET, "/api/bottling/orders", { query: { status: str(a.status) || undefined } })) as { orders: Row[] };
      return { total: r.orders.length, orders: r.orders.slice(0, lim(a.limit, 50, 200)).map((o) => ({ ...(o.track as Row), date: o.date, materialReady: o.ready, url: `${ctx.origin}/inventory/plant/orders/${o.id}` })) };
    },
  },
  {
    name: "get_plant_order", title: "Get a plant order", app: "bottling", readOnly: true,
    description: "One client order: details, progress, material shortfalls, its production runs and dispatches.",
    input: S.obj({ order_id: S.str("The order's id") }, ["order_id"]),
    run: async (ctx, a) => {
      const id = str(a.order_id);
      const r = must(await ctx.call(plantOrderRoute.GET, `/api/bottling/orders/${id}`, { params: { id } })) as Row;
      return { order: r.order, progress: r.track, materialCheck: r.check,
        runs: ((r.runs as Row[]) ?? []).map((x) => pick(x, ["id", "number", "date", "status", "batchNo", "filled", "boxes", "qc"])),
        dispatches: ((r.dispatches as Row[]) ?? []).map((x) => pick(x, ["id", "number", "challan", "date", "status", "boxes", "damaged", "vehicle", "invoiceNo"])) };
    },
  },
  {
    name: "list_production_runs", title: "List production runs", app: "bottling", readOnly: true,
    description: "Production runs (filling) with bottles, boxes and wastage. Filter by status (pending approval, approved).",
    input: S.obj({ status: S.str("pending, approved, reversed or discarded", { enum: ["pending", "approved", "reversed", "discarded"] }), from: DATE("From"), to: DATE("To"), limit: S.int("Max results (default 50, max 200)", { minimum: 1, maximum: 200 }) }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(plantRunsRoute.GET, "/api/bottling/runs", { query: { status: str(a.status) || undefined, from: day(a.from, "from"), to: day(a.to, "to") } })) as { runs: Row[] };
      return { total: r.runs.length, runs: r.runs.slice(0, lim(a.limit, 50, 200)).map((x) => ({ ...pick(x, ["id", "number", "date", "shift", "status", "product", "batchNo", "filled", "boxes", "qc", "by", "approver"]), maths: x.maths })) };
    },
  },
  {
    name: "list_dispatches", title: "List dispatches", app: "bottling", readOnly: true,
    description: "Dispatches from the plant: product, boxes, damaged/replaced, order and client.",
    input: S.obj({ from: DATE("From"), to: DATE("To"), limit: S.int("Max results (default 50, max 200)", { minimum: 1, maximum: 200 }) }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(plantDispatchRoute.GET, "/api/bottling/dispatch", { query: { from: day(a.from, "from"), to: day(a.to, "to") } })) as { dispatches: Row[] };
      return { total: r.dispatches.length, dispatches: r.dispatches.slice(0, lim(a.limit, 50, 200)).map((x) => pick(x, ["id", "number", "date", "status", "product", "boxes", "bottles", "damaged", "perBox", "order", "party", "vehicle", "challan", "invoiceNo"])) };
    },
  },
  {
    name: "plant_report", title: "Plant report", app: "bottling", readOnly: true,
    description: "Plant reports for a period: production, wastage (by brand), reconciliation (opening + received − used − wasted = closing), client statement, orders, dispatch, grn (goods inward), or trace (one batch number end to end).",
    input: S.obj({
      type: S.str("Report", { enum: ["production", "wastage", "reconciliation", "client", "orders", "dispatch", "grn", "trace"] }),
      plant: S.str("Plant (location) id"), from: DATE("From"), to: DATE("To"), party: S.str("Client (for the client statement)"), batch: S.str("Batch number (for trace)"),
    }, ["type"]),
    run: async (ctx, a) => {
      const r = must(await ctx.call(plantReportsRoute.GET, "/api/bottling/reports", { query: { type: str(a.type), plant: str(a.plant) || undefined, from: day(a.from, "from"), to: day(a.to, "to"), party: str(a.party) || undefined, batch: str(a.batch) || undefined } })) as Row;
      return Array.isArray(r.rows) ? { total: r.rows.length, rows: r.rows.slice(0, 300) } : r;
    },
  },

  // ── Email ─────────────────────────────────────────────────────────────
  {
    name: "list_email_threads", title: "Email inbox", app: "email", readOnly: true,
    description: "Conversations in the team's email inbox (the mailboxes the person works in): sender, subject, snippet, who it's assigned to, read state and open/closed, newest first, plus inbox counts.",
    input: S.obj({
      filter: S.str("open (default), mine, unassigned, closed or all", { enum: ["open", "mine", "unassigned", "closed", "all"] }),
      query: S.str("Text to match (sender, subject)"), mailbox_id: S.str("Only this mailbox"), offset: S.int("Skip this many (50 per page)", { minimum: 0 }),
    }),
    run: async (ctx, a) => {
      const [r, people] = await Promise.all([
        ctx.call(emailThreadsRoute.GET, "/api/email/threads", { query: { f: str(a.filter) || "open", q: str(a.query) || undefined, box: str(a.mailbox_id) || undefined, offset: num(a.offset) } }).then(must) as Promise<{ threads: Row[]; counts: Row }>,
        teamNames(ctx),
      ]);
      return { counts: r.counts, threads: r.threads.map((t) => ({ ...pick(t, ["id", "subject", "peer", "peerName", "mailboxName", "status", "snippet", "lastMessageAt", "leadId"]), unread: !!t.unread,
        assignedTo: t.assignedTo ? people.get(String(t.assignedTo)) ?? t.assignedTo : null, url: `${ctx.origin}/email?t=${t.id}` })) };
    },
  },
  {
    name: "get_email_thread", title: "Read an email conversation", app: "email", readOnly: true,
    description: "One email conversation with its messages (text, oldest first, including the team's private notes), the mailbox, and the linked contact and CRM lead. Leaves its unread state as it was.",
    input: S.obj({ thread_id: S.str("The conversation's id") }, ["thread_id"]),
    run: async (ctx, a) => {
      const id = str(a.thread_id);
      const wasUnread = !!emailThreads.get(id)?.unread;
      const r = must(await ctx.call(emailThreadRoute.GET, `/api/email/threads/${id}`, { params: { id } })) as Row;
      const t = r.thread as Row, msgs = (r.messages as Row[]) ?? [];
      // Opening a conversation marks it read for the whole team: an assistant only looking leaves it as it was
      if (wasUnread) await ctx.call(emailThreadRoute.PATCH, `/api/email/threads/${id}`, { method: "PATCH", params: { id }, body: { unread: true } });
      return { ...pick(t, ["id", "subject", "peer", "peerName", "status", "assignedTo", "lastMessageAt"]), mailbox: r.mailbox ? pick(r.mailbox as Row, ["name", "address"]) : null,
        lead: r.lead ?? null, contact: r.contact ?? null,
        messages: msgs.slice(-40).map((m) => ({ ...pick(m, ["direction", "kind", "fromAddr", "fromName", "toAddr", "cc", "subject", "status", "createdAt"]), text: String(m.text ?? "").slice(0, 8000),
          attachments: Array.isArray(m.attachments) ? (m.attachments as Row[]).map((x) => x.name ?? x.filename) : undefined })),
        otherConversations: ((r.others as Row[]) ?? []).map((o) => pick(o, ["id", "subject", "status", "lastMessageAt"])), url: `${ctx.origin}/email?t=${id}` };
    },
  },
  {
    name: "update_email_thread", title: "Assign or close an email conversation", app: "email", readOnly: false,
    description: "Assign an email conversation to a teammate (they're notified), close or reopen it, mark it unread, or link it to a CRM lead. Sends nothing to the customer.",
    input: S.obj({
      thread_id: S.str("The conversation's id"), assignee: S.str("\"me\", \"unassigned\", or a teammate's name or id"),
      status: S.str("open or closed", { enum: ["open", "closed"] }), unread: S.bool("true to mark unread"), lead_id: S.str("CRM lead to link, or \"\" to unlink"),
    }, ["thread_id"]),
    run: async (ctx, a) => {
      const id = str(a.thread_id), body: Row = {};
      if (a.assignee !== undefined) {
        const v = str(a.assignee);
        if (!v || /^(none|unassigned)$/i.test(v)) body.assignedTo = null;
        else if (v === "me") body.assignedTo = ctx.user.id;
        else { const people = [...(await teamNames(ctx))].map(([pid, name]) => ({ id: pid, name }));
          const m = people.find((x) => x.id === v) ?? people.find((x) => x.name.toLowerCase() === v.toLowerCase()) ?? people.find((x) => x.name.toLowerCase().includes(v.toLowerCase()));
          if (!m) throw new ToolError(`No active teammate called "${v}"`); body.assignedTo = m.id; }
      }
      if (str(a.status)) body.status = str(a.status);
      if (a.unread !== undefined) body.unread = !!a.unread;
      if (a.lead_id !== undefined) body.leadId = str(a.lead_id) || null;
      if (!Object.keys(body).length) throw new ToolError("Nothing to change");
      must(await ctx.call(emailThreadRoute.PATCH, `/api/email/threads/${id}`, { method: "PATCH", params: { id }, body }));
      return { updated: true, changed: Object.keys(body), url: `${ctx.origin}/email?t=${id}` };
    },
  },
  {
    name: "add_email_note", title: "Add a private note to an email conversation", app: "email", readOnly: false,
    description: "Add a private note for the team on an email conversation (e.g. a suggested reply or what to do next). It is never sent to the customer.",
    input: S.obj({ thread_id: S.str("The conversation's id"), text: S.str("The note") }, ["thread_id", "text"]),
    run: async (ctx, a) => {
      const id = str(a.thread_id);
      must(await ctx.call(emailReplyRoute.POST, `/api/email/threads/${id}/reply`, { method: "POST", params: { id }, form: { note: "1", text: str(a.text) } }));
      return { added: true, url: `${ctx.origin}/email?t=${id}` };
    },
  },
  {
    name: "list_email_campaigns", title: "Email campaigns", app: "email", readOnly: true,
    description: "Email managers: marketing campaigns with status, schedule, lists and results (sent, failed, opened, clicked, unsubscribed).",
    input: S.obj({}),
    run: async (ctx) => {
      const r = must(await ctx.call(emailCampaignsRoute.GET, "/api/email/campaigns")) as { campaigns: Row[] };
      return r.campaigns.map((c) => ({ ...pick(c, ["id", "name", "subject", "status", "from", "lists", "scheduledAt", "startedAt", "finishedAt"]), stats: c.stats }));
    },
  },
];
