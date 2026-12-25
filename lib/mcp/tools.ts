/**
 * The tools the MCP server offers. Each one calls the suite's own API as the signed-in person,
 * so they only ever see and change what that person could in the app.
 * A tool is listed only when its app is switched on for this workspace and this person.
 */
import type { PublicUser } from "@/lib/db";
import { errorOf, type Call, type CallResult } from "./call";

import * as pipelineRoute from "@/app/api/pipeline/route";
import * as leadsRoute from "@/app/api/leads/route";
import * as leadRoute from "@/app/api/leads/[id]/route";
import * as commentsRoute from "@/app/api/leads/[id]/comments/route";
import * as teamRoute from "@/app/api/team/route";
import * as tasksRoute from "@/app/api/tasks/route";
import * as taskRoute from "@/app/api/tasks/[id]/route";
import * as invoicesRoute from "@/app/api/invoices/route";
import * as invoiceRoute from "@/app/api/invoices/[id]/route";
import * as paymentsRoute from "@/app/api/invoices/[id]/payments/route";
import * as contactsRoute from "@/app/api/contacts/route";
import * as contactRoute from "@/app/api/contacts/[id]/route";
import * as companiesRoute from "@/app/api/companies/route";
import * as companyRoute from "@/app/api/companies/[id]/route";
import * as timelineRoute from "@/app/api/leads/[id]/timeline/route";
import * as conversationRoute from "@/app/api/leads/[id]/conversation/route";
import * as analysisRoute from "@/app/api/leads/analysis/route";
import * as disciplineRoute from "@/app/api/leads/discipline/route";
import * as dashboardRoute from "@/app/api/dashboard/route";
import * as aiLeadRoute from "@/app/api/ai/lead/[id]/route";
import * as insightsRoute from "@/app/api/ai/insights/route";

export type Ctx = { user: PublicUser; call: Call; origin: string; apps: string[] };
type Schema = { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };
export type Tool = {
  name: string; title: string; description: string; app: string | null; input: Schema;
  readOnly: boolean; destructive?: boolean;
  run: (ctx: Ctx, a: Record<string, unknown>) => Promise<unknown>;
};

/** A tool's failure: shown to the assistant as an error result */
export class ToolError extends Error {}
const must = (r: CallResult) => { if (!r.ok) throw new ToolError(errorOf(r)); return r.data; };
const str = (v: unknown) => (typeof v === "string" ? v.trim() : v === undefined || v === null ? "" : String(v));
const num = (v: unknown) => (v === undefined || v === null || v === "" ? undefined : Number(v));
const rupees = (paise: number) => Math.round(paise) / 100;
const pick = <T extends Record<string, unknown>>(o: T, keys: string[]) => Object.fromEntries(keys.filter((k) => o[k] !== undefined && o[k] !== null && o[k] !== "").map((k) => [k, o[k]]));

const S = {
  str: (description: string, extra: Record<string, unknown> = {}) => ({ type: "string", description, ...extra }),
  num: (description: string, extra: Record<string, unknown> = {}) => ({ type: "number", description, ...extra }),
  int: (description: string, extra: Record<string, unknown> = {}) => ({ type: "integer", description, ...extra }),
  bool: (description: string) => ({ type: "boolean", description }),
  obj: (properties: Record<string, unknown>, required: string[] = []): Schema => ({ type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false }),
};

type Stage = { id: string; name: string; type?: string; leads?: Record<string, unknown>[] };
type Lead = Record<string, unknown> & { id: string; name: string; stageId: string; assignedTo?: string | null };

async function team(ctx: Ctx) { return must(await ctx.call(teamRoute.GET, "/api/team")) as { id: string; name: string }[]; }
async function stages(ctx: Ctx) { return must(await ctx.call(pipelineRoute.GET, "/api/pipeline")) as Stage[]; }
function stageId(list: Stage[], v: string): string {
  const s = list.find((x) => x.id === v) ?? list.find((x) => x.name.toLowerCase() === v.toLowerCase());
  if (!s) throw new ToolError(`Unknown stage "${v}". Stages: ${list.map((x) => x.name).join(", ")}`);
  return s.id;
}
function userId(ctx: Ctx, list: { id: string; name: string }[], v: string): string | null {
  if (!v || v === "none" || v === "unassigned") return null;
  if (v === "me") return ctx.user.id;
  const t = list.find((x) => x.id === v) ?? list.find((x) => x.name.toLowerCase() === v.toLowerCase()) ?? list.filter((x) => x.name.toLowerCase().includes(v.toLowerCase())).at(0);
  if (!t) throw new ToolError(`No active teammate called "${v}"`);
  return t.id;
}
const leadOut = (ctx: Ctx, l: Lead, stageName: Map<string, string>, people: Map<string, string>) => ({
  id: l.id, name: l.name, ...pick(l, ["company", "phone", "email", "city", "source", "tags", "nextFollowUpAt", "createdAt", "lostReason"]),
  value: l.value, stage: stageName.get(l.stageId) ?? l.stageId,
  owner: l.assignedTo ? people.get(l.assignedTo) ?? l.assignedTo : null,
  url: `${ctx.origin}/crm/leads/${l.id}`,
});
const invOut = (ctx: Ctx, d: Record<string, unknown>) => ({
  id: d.id, type: d.type, number: d.number, status: d.status, customer: d.customerName,
  issueDate: d.issueDate, dueDate: d.dueDate, total_rupees: rupees(Number(d.total) || 0), paid_rupees: rupees(Number(d.paid) || 0),
  due_rupees: rupees(Math.max(0, (Number(d.total) || 0) - (Number(d.paid) || 0))), url: `${ctx.origin}/invoicing/invoices/${d.id}`,
});

export const TOOLS: Tool[] = [
  // ── General ───────────────────────────────────────────────────────────
  {
    name: "whoami", title: "Who am I", app: null, readOnly: true,
    description: "The signed-in person, their role, and the apps they can use in this workspace. Call this first if unsure what's available.",
    input: S.obj({}),
    run: async (ctx) => ({ id: ctx.user.id, name: ctx.user.name, email: ctx.user.email, role: ctx.user.role, apps: ctx.apps, workspace: ctx.origin }),
  },
  {
    name: "list_team", title: "List teammates", app: null, readOnly: true,
    description: "Active teammates (id and name), for assigning leads and tasks.",
    input: S.obj({}),
    run: async (ctx) => team(ctx),
  },

  // ── CRM ───────────────────────────────────────────────────────────────
  {
    name: "list_stages", title: "Pipeline stages", app: "crm", readOnly: true,
    description: "The sales pipeline's stages in order, with how many leads the person can see in each.",
    input: S.obj({}),
    run: async (ctx) => (await stages(ctx)).map((s) => ({ id: s.id, name: s.name, type: s.type, leads: s.leads?.length ?? 0 })),
  },
  {
    name: "search_leads", title: "Search leads", app: "crm", readOnly: true,
    description: "Find leads (deals) the person can see. Filter by text (name, phone, email, company), stage, owner, or overdue follow-ups. Newest first.",
    input: S.obj({
      query: S.str("Text to match in name, phone, email or company"),
      stage: S.str("Stage name or id"),
      owner: S.str("\"me\", \"unassigned\", or a teammate's name or id"),
      follow_up: S.str("\"overdue\" for follow-ups in the past, \"today\" for due today", { enum: ["overdue", "today"] }),
      include_closed: S.bool("Include won and lost leads (default false)"),
      limit: S.int("Max results (default 20, max 100)", { minimum: 1, maximum: 100 }),
    }),
    run: async (ctx, a) => {
      const [list, people] = await Promise.all([stages(ctx), team(ctx)]);
      const names = new Map(list.map((s) => [s.id, s.name])), who = new Map(people.map((p) => [p.id, p.name]));
      const closed = new Set(list.filter((s) => s.type === "won" || s.type === "lost").map((s) => s.id));
      const st = str(a.stage) ? stageId(list, str(a.stage)) : null;
      const ow = str(a.owner);
      const owner = ow ? (ow === "unassigned" ? "none" : userId(ctx, people, ow)) : undefined;
      const q = str(a.query).toLowerCase(), qd = q.replace(/\D/g, "");
      const today = new Date().toISOString().slice(0, 10);
      let leads = list.flatMap((s) => (s.leads ?? []) as Lead[]);
      leads = leads.filter((l) => {
        if (st ? l.stageId !== st : !a.include_closed && closed.has(l.stageId)) return false;
        if (owner !== undefined && (owner === "none" ? !!l.assignedTo : l.assignedTo !== owner)) return false;
        if (q && ![l.name, l.company, l.email].some((x) => typeof x === "string" && x.toLowerCase().includes(q)) && !(qd.length >= 4 && String(l.phone ?? "").replace(/\D/g, "").includes(qd))) return false;
        const f = typeof l.nextFollowUpAt === "string" ? l.nextFollowUpAt : "";
        if (a.follow_up === "overdue" && !(f && f < new Date().toISOString())) return false;
        if (a.follow_up === "today" && f.slice(0, 10) !== today) return false;
        return true;
      }).sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)));
      const limit = Math.min(100, Math.max(1, num(a.limit) ?? 20));
      return { total: leads.length, leads: leads.slice(0, limit).map((l) => leadOut(ctx, l, names, who)) };
    },
  },
  {
    name: "get_lead", title: "Get a lead", app: "crm", readOnly: true,
    description: "One lead's details and its latest notes and activity.",
    input: S.obj({ lead_id: S.str("The lead's id") }, ["lead_id"]),
    run: async (ctx, a) => {
      const id = str(a.lead_id);
      const [lead, notes, list, people] = await Promise.all([
        ctx.call(leadRoute.GET, `/api/leads/${id}`, { params: { id } }).then(must) as Promise<Lead>,
        ctx.call(commentsRoute.GET, `/api/leads/${id}/comments`, { params: { id } }).then(must) as Promise<Record<string, unknown>[]>,
        stages(ctx), team(ctx),
      ]);
      const DROP = new Set(["userAgent", "clientIp", "fbc", "fbp", "pixelEventId", "custom"]);
      const extra = Object.fromEntries(Object.entries(lead).filter(([k, v]) => v !== null && v !== "" && !DROP.has(k)));
      const who = new Map(people.map((p) => [p.id, p.name]));
      return { ...extra, ...leadOut(ctx, lead, new Map(list.map((s) => [s.id, s.name])), who),
        notes: (Array.isArray(notes) ? notes : []).slice(0, 25).map((n) => ({ at: n.createdAt, by: n.userName ?? (n.userId ? who.get(String(n.userId)) : null), kind: n.kind, text: n.body })) };
    },
  },
  {
    name: "create_lead", title: "Create a lead", app: "crm", readOnly: false,
    description: "Add a new lead to the pipeline. It starts in the first stage.",
    input: S.obj({
      name: S.str("Person or business name"), phone: S.str("Phone with country code if known"), email: S.str("Email"),
      company: S.str("Company"), value_rupees: S.num("Expected deal value in rupees"), notes: S.str("Anything to note on the lead"),
      owner: S.str("\"me\", or a teammate's name or id (default: unassigned)"),
    }, ["name"]),
    run: async (ctx, a) => {
      const people = str(a.owner) ? await team(ctx) : [];
      const body = { name: str(a.name), phone: str(a.phone) || undefined, email: str(a.email) || undefined, company: str(a.company) || undefined,
        value: num(a.value_rupees), note: str(a.notes) || undefined, assignedTo: str(a.owner) ? userId(ctx, people, str(a.owner)) : undefined };
      const l = must(await ctx.call(leadsRoute.POST, "/api/leads", { method: "POST", body })) as Lead;
      return { created: true, id: l.id, name: l.name, url: `${ctx.origin}/crm/leads/${l.id}` };
    },
  },
  {
    name: "update_lead", title: "Update a lead", app: "crm", readOnly: false,
    description: "Change a lead: move it to another stage, set its value, owner, next follow-up or tags. Only the fields given are changed.",
    input: S.obj({
      lead_id: S.str("The lead's id"),
      stage: S.str("New stage name or id"),
      value_rupees: S.num("Deal value in rupees"),
      owner: S.str("\"me\", \"unassigned\", or a teammate's name or id"),
      follow_up_at: S.str("Next follow-up as an ISO date-time (e.g. 2026-12-01T10:00:00+05:30), or \"\" to clear"),
      tags: { type: "array", items: { type: "string" }, description: "Replace the lead's tags" },
      lost_reason: S.str("Why it was lost (when moving to a lost stage)"),
    }, ["lead_id"]),
    run: async (ctx, a) => {
      const id = str(a.lead_id);
      const body: Record<string, unknown> = {};
      if (str(a.stage)) body.stageId = stageId(await stages(ctx), str(a.stage));
      if (a.value_rupees !== undefined) body.value = num(a.value_rupees);
      if (a.owner !== undefined) body.assignedTo = userId(ctx, await team(ctx), str(a.owner));
      if (a.follow_up_at !== undefined) body.nextFollowUpAt = str(a.follow_up_at) || null;
      if (Array.isArray(a.tags)) body.tags = a.tags;
      if (a.lost_reason !== undefined) body.lostReason = str(a.lost_reason);
      if (!Object.keys(body).length) throw new ToolError("Nothing to change");
      const l = must(await ctx.call(leadRoute.PATCH, `/api/leads/${id}`, { method: "PATCH", params: { id }, body })) as Lead;
      return { updated: true, id: l.id, name: l.name, changed: Object.keys(body), url: `${ctx.origin}/crm/leads/${l.id}` };
    },
  },
  // ── Lead analysis ───────────────────────────────────────────────────────
  {
    name: "lead_conversation", title: "Lead's chat", app: "crm", readOnly: true,
    description: "A lead's WhatsApp (and other channel) messages, oldest first: who wrote, when, text, delivery status. Use it to read what the customer actually said.",
    input: S.obj({ lead_id: S.str("The lead's id"), limit: S.int("Most recent messages to return (default 300, max 1000)", { minimum: 10, maximum: 1000 }) }, ["lead_id"]),
    run: async (ctx, a) => { const id = str(a.lead_id); return must(await ctx.call(conversationRoute.GET, `/api/leads/${id}/conversation`, { params: { id }, query: { limit: num(a.limit) } })); },
  },
  {
    name: "lead_timeline", title: "Lead's full timeline", app: "crm", readOnly: true,
    description: "Everything that happened to a lead in time order (created, first reply, notes, stage/system changes, messages both ways, tasks), plus handling facts: first reply minutes, average reply minutes, days since the customer wrote, days since we contacted, waiting for our reply, overdue follow-up, and the last saved AI analysis.",
    input: S.obj({ lead_id: S.str("The lead's id"), limit: S.int("Max events (default 400)", { minimum: 10, maximum: 1000 }) }, ["lead_id"]),
    run: async (ctx, a) => { const id = str(a.lead_id); return must(await ctx.call(timelineRoute.GET, `/api/leads/${id}/timeline`, { params: { id }, query: { limit: num(a.limit) } })); },
  },
  {
    name: "export_leads", title: "Leads for analysis", app: "crm", readOnly: true,
    description: "Leads created in a date range (that the person may see), one page at a time, with stage and outcome (open/won/lost), owner, source, UTM/ad click ids, value, first reply minutes, messages each way, last message time, next follow-up, lost reason and AI score. Page through to analyse all of them.",
    input: S.obj({ from: S.str("Start date YYYY-MM-DD (default 90 days ago)"), to: S.str("End date YYYY-MM-DD (default today)"), page: S.int("Page number (default 1)", { minimum: 1 }), limit: S.int("Leads per page (default 100, max 500)", { minimum: 1, maximum: 500 }) }),
    run: async (ctx, a) => must(await ctx.call(analysisRoute.GET, "/api/leads/analysis", { query: { from: str(a.from), to: str(a.to), page: num(a.page), limit: num(a.limit) } })),
  },
  {
    name: "leads_report", title: "Sales report", app: "crm", readOnly: true,
    description: "Totals for a period: new/won/lost leads and win rate vs the previous period, pipeline by stage, results by source and campaign, by salesperson, reply speed (median first reply, share within 1 hour, leads still waiting), lost reasons, WhatsApp volume, when leads arrive, and a breakdown by any field.",
    input: S.obj({
      range: S.str("Period", { enum: ["7d", "30d", "90d", "12m", "all"] }),
      breakdown: S.str("Extra breakdown: source, stage, owner, or a custom field key (default source)"),
      owner: S.str("A teammate id to look at only their leads (admins), or \"me\""),
    }),
    run: async (ctx, a) => must(await ctx.call(dashboardRoute.GET, "/api/dashboard", { query: { range: str(a.range) || "30d", breakdown: str(a.breakdown) || "source", owner: str(a.owner) === "me" ? ctx.user.id : str(a.owner), tz: 330 } })),
  },
  {
    name: "followup_check", title: "Follow-up check", app: "crm", readOnly: true,
    description: "Open leads needing attention, per salesperson: overdue follow-ups, customers waiting for our reply, never contacted, and no contact for 7+ days, with example leads; plus the hottest leads by saved AI score.",
    input: S.obj({}),
    run: async (ctx) => must(await ctx.call(disciplineRoute.GET, "/api/leads/discipline")),
  },
  {
    name: "analyse_lead", title: "AI analysis of a lead", app: "crm", readOnly: false,
    description: "Run the CRM's AI on one lead (needs an AI model set up in the CRM): summary, intent, score 0-100, hot/warm/cold, buying signals, objections, risks, next step and a ready WhatsApp message. The result is saved on the lead.",
    input: S.obj({ lead_id: S.str("The lead's id") }, ["lead_id"]),
    run: async (ctx, a) => { const id = str(a.lead_id); return must(await ctx.call(aiLeadRoute.POST, `/api/ai/lead/${id}`, { method: "POST", params: { id } })); },
  },
  {
    name: "sales_insights", title: "Weekly sales insights", app: "crm", readOnly: true,
    description: "The CRM's saved AI sales reports, newest first: what's working, problems, lost-deal themes, source and team notes, and recommended actions. Only for people who see all leads.",
    input: S.obj({}),
    run: async (ctx) => must(await ctx.call(insightsRoute.GET, "/api/ai/insights")),
  },
  {
    name: "add_lead_note", title: "Add a note to a lead", app: "crm", readOnly: false,
    description: "Post a comment on a lead's activity (call notes, what the customer said, next steps).",
    input: S.obj({ lead_id: S.str("The lead's id"), text: S.str("The note") }, ["lead_id", "text"]),
    run: async (ctx, a) => {
      const id = str(a.lead_id);
      must(await ctx.call(commentsRoute.POST, `/api/leads/${id}/comments`, { method: "POST", params: { id }, body: { body: str(a.text) } }));
      return { added: true, url: `${ctx.origin}/crm/leads/${id}` };
    },
  },
  {
    name: "list_tasks", title: "List tasks", app: "crm", readOnly: true,
    description: "Tasks the person can see: their own by default, or for one lead.",
    input: S.obj({
      status: S.str("open (default), done or all", { enum: ["open", "done", "all"] }),
      mine_only: S.bool("Only tasks assigned to me (default true unless lead_id is given)"),
      lead_id: S.str("Only this lead's tasks"),
    }),
    run: async (ctx, a) => {
      const mine = a.mine_only ?? !a.lead_id;
      const rows = must(await ctx.call(tasksRoute.GET, "/api/tasks", { query: { status: str(a.status) || "open", assignee: mine ? "me" : undefined, leadId: str(a.lead_id) || undefined } })) as Record<string, unknown>[];
      return rows.slice(0, 200).map((t) => ({ ...pick(t, ["id", "title", "dueAt", "leadId", "leadName", "assigneeName"]), done: !!t.done }));
    },
  },
  {
    name: "create_task", title: "Create a task", app: "crm", readOnly: false,
    description: "Add a to-do, optionally for a lead and for a teammate (they're notified).",
    input: S.obj({
      title: S.str("What to do"), due_at: S.str("When, as an ISO date-time"), lead_id: S.str("The lead it's about"),
      assignee: S.str("\"me\" (default) or a teammate's name or id"),
    }, ["title"]),
    run: async (ctx, a) => {
      const assigneeId = str(a.assignee) ? userId(ctx, await team(ctx), str(a.assignee)) : ctx.user.id;
      const t = must(await ctx.call(tasksRoute.POST, "/api/tasks", { method: "POST", body: { title: str(a.title), dueAt: str(a.due_at) || null, leadId: str(a.lead_id) || null, assigneeId } })) as Record<string, unknown>;
      return { created: true, ...pick(t, ["id", "title", "dueAt", "leadName"]) };
    },
  },
  {
    name: "complete_task", title: "Complete a task", app: "crm", readOnly: false,
    description: "Mark a task done (or not done).",
    input: S.obj({ task_id: S.str("The task's id"), done: S.bool("true to mark done (default), false to reopen") }, ["task_id"]),
    run: async (ctx, a) => {
      const id = str(a.task_id);
      const t = must(await ctx.call(taskRoute.PATCH, `/api/tasks/${id}`, { method: "PATCH", params: { id }, body: { done: a.done !== false } })) as Record<string, unknown>;
      return { id: t.id, title: t.title, done: !!t.done };
    },
  },

  // ── Billing ───────────────────────────────────────────────────────────
  {
    name: "list_invoices", title: "List quotes and invoices", app: "invoice", readOnly: true,
    description: "Quotes and invoices the person can see, newest first, with amounts in rupees. Filter by type, status or text (number or customer).",
    input: S.obj({
      type: S.str("invoice or quote", { enum: ["invoice", "quote"] }),
      status: S.str("e.g. draft, sent, paid, partially_paid, overdue, accepted, declined, archived"),
      query: S.str("Invoice number or customer name"),
      limit: S.int("Max results (default 25, max 100)", { minimum: 1, maximum: 100 }),
    }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(invoicesRoute.GET, "/api/invoices", { query: { type: str(a.type) || undefined, status: str(a.status) || undefined, q: str(a.query) || undefined } })) as { invoices: Record<string, unknown>[]; summary: Record<string, number> };
      const limit = Math.min(100, Math.max(1, num(a.limit) ?? 25));
      const s = r.summary ?? {};
      return { total: r.invoices.length, invoices: r.invoices.slice(0, limit).map((d) => invOut(ctx, d)),
        summary_rupees: Object.fromEntries(Object.entries(s).map(([k, v]) => [k, rupees(Number(v) || 0)])) };
    },
  },
  {
    name: "get_invoice", title: "Get a quote or invoice", app: "invoice", readOnly: true,
    description: "One quote or invoice with its line items and payments (amounts in rupees).",
    input: S.obj({ invoice_id: S.str("The quote or invoice id") }, ["invoice_id"]),
    run: async (ctx, a) => {
      const id = str(a.invoice_id);
      const d = must(await ctx.call(invoiceRoute.GET, `/api/invoices/${id}`, { params: { id } })) as Record<string, unknown>;
      const items = (Array.isArray(d.items) ? d.items : []) as Record<string, unknown>[];
      const pays = (Array.isArray(d.payments) ? d.payments : []) as Record<string, unknown>[];
      return { ...invOut(ctx, d), ...pick(d, ["customerGstin", "customerPhone", "customerEmail", "customerAddress", "notes", "leadId", "contactId"]),
        items: items.map((i) => ({ description: i.description, hsn: i.hsn ?? undefined, qty: i.qty, unit: i.unit ?? undefined, rate_rupees: rupees(Number(i.rate) || 0), discount_pct: i.discountPct || undefined, gst_rate: i.gstRate })),
        payments: pays.map((p) => ({ date: p.paidOn ?? p.createdAt, amount_rupees: rupees(Number(p.amount) || 0), mode: p.method ?? undefined, reference: p.reference ?? undefined })) };
    },
  },
  {
    name: "create_draft_document", title: "Draft a quote or invoice", app: "invoice", readOnly: false,
    description: "Create a DRAFT quote or invoice (nothing is sent). Prices are in rupees, before GST. Link it to a lead or contact when known so the customer's details fill in.",
    input: S.obj({
      type: S.str("quote or invoice", { enum: ["quote", "invoice"] }),
      customer_name: S.str("Customer name"),
      lead_id: S.str("The lead it's for"), contact_id: S.str("The contact it's for"),
      customer_phone: S.str("Customer phone"), customer_email: S.str("Customer email"), customer_gstin: S.str("Customer GSTIN"),
      items: { type: "array", minItems: 1, items: S.obj({
        description: S.str("What it is"), qty: S.num("Quantity"), rate_rupees: S.num("Price per unit in rupees, before GST"),
        gst_rate: S.num("GST % (e.g. 18)"), hsn: S.str("HSN/SAC code"), unit: S.str("Unit, e.g. pcs"), discount_pct: S.num("Discount %"),
      }, ["description", "qty", "rate_rupees"]) },
      notes: S.str("Notes printed on the document"),
    }, ["type", "customer_name", "items"]),
    run: async (ctx, a) => {
      const items = (Array.isArray(a.items) ? a.items : []) as Record<string, unknown>[];
      const body = {
        type: str(a.type), customerName: str(a.customer_name), leadId: str(a.lead_id) || undefined, contactId: str(a.contact_id) || undefined,
        customerPhone: str(a.customer_phone) || undefined, customerEmail: str(a.customer_email) || undefined, customerGstin: str(a.customer_gstin) || undefined,
        notes: str(a.notes) || undefined,
        items: items.map((i) => ({ description: str(i.description), qty: Number(i.qty), rate: Math.round(Number(i.rate_rupees) * 100), gstRate: num(i.gst_rate) ?? 0, hsn: str(i.hsn) || undefined, unit: str(i.unit) || undefined, discountPct: num(i.discount_pct) ?? 0 })),
      };
      const d = must(await ctx.call(invoicesRoute.POST, "/api/invoices", { method: "POST", body })) as Record<string, unknown>;
      return { created: true, ...invOut(ctx, d) };
    },
  },
  {
    name: "record_payment", title: "Record a payment", app: "invoice", readOnly: false, destructive: true,
    description: "Record money received against an invoice (this also issues a draft invoice). Amount in rupees.",
    input: S.obj({
      invoice_id: S.str("The invoice id"), amount_rupees: S.num("Amount received in rupees"),
      date: S.str("Date received, YYYY-MM-DD (default today)"), mode: S.str("How it was paid, e.g. UPI, cash, bank transfer"), reference: S.str("UTR / cheque no. / note"),
    }, ["invoice_id", "amount_rupees"]),
    run: async (ctx, a) => {
      const id = str(a.invoice_id);
      must(await ctx.call(paymentsRoute.POST, `/api/invoices/${id}/payments`, { method: "POST", params: { id },
        body: { amount: Math.round(Number(a.amount_rupees) * 100), paidOn: str(a.date) || undefined, method: str(a.mode) || undefined, reference: str(a.reference) || undefined } }));
      const d = must(await ctx.call(invoiceRoute.GET, `/api/invoices/${id}`, { params: { id } })) as Record<string, unknown>;
      return { recorded: true, ...invOut(ctx, d) };
    },
  },

  // ── Contacts ──────────────────────────────────────────────────────────
  {
    name: "search_contacts", title: "Search people", app: null, readOnly: true,
    description: "People in Contacts (customers, leads' contacts) the person can see. Match by name, phone, email or company.",
    input: S.obj({ query: S.str("Text to match"), label: S.str("Only people with this label"), limit: S.int("Max results (default 25, max 100)", { minimum: 1, maximum: 100 }) }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(contactsRoute.GET, "/api/contacts", { query: { q: str(a.query) || undefined, label: str(a.label) || undefined, limit: Math.min(100, num(a.limit) ?? 25) } })) as { contacts: Record<string, unknown>[]; all?: number };
      return { total: r.all, people: r.contacts.map((c) => ({ ...pick(c, ["id", "name", "jobTitle", "company", "companyId", "phone", "email", "labels"]), url: `${ctx.origin}/contacts/${c.id}` })) };
    },
  },
  {
    name: "get_contact", title: "Get a person", app: null, readOnly: true,
    description: "A person's details plus their deals, quotes/invoices and projects (each only if the person can use that app).",
    input: S.obj({ contact_id: S.str("The contact's id") }, ["contact_id"]),
    run: async (ctx, a) => {
      const id = str(a.contact_id);
      const r = must(await ctx.call(contactRoute.GET, `/api/contacts/${id}`, { params: { id } })) as Record<string, unknown>;
      const { team: _t, crm: _c, ...rest } = r;
      return { ...rest, url: `${ctx.origin}/contacts/${id}` };
    },
  },
  {
    name: "search_companies", title: "Search companies", app: null, readOnly: true,
    description: "Businesses in Contacts the person can see.",
    input: S.obj({ query: S.str("Text to match in the name") }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(companiesRoute.GET, "/api/companies", { query: { q: str(a.query) || undefined } }));
      const list = (Array.isArray(r) ? r : (r as { companies: Record<string, unknown>[] }).companies) as Record<string, unknown>[];
      return list.slice(0, 100).map((c) => ({ ...pick(c, ["id", "name", "industry", "phone", "email", "website", "gstin", "city", "state", "people"]), url: `${ctx.origin}/contacts/companies/${c.id}` }));
    },
  },
  {
    name: "get_company", title: "Get a company", app: null, readOnly: true,
    description: "A business with its people, deals, quotes/invoices and projects.",
    input: S.obj({ company_id: S.str("The company's id") }, ["company_id"]),
    run: async (ctx, a) => {
      const id = str(a.company_id);
      const r = must(await ctx.call(companyRoute.GET, `/api/companies/${id}`, { params: { id } })) as Record<string, unknown>;
      const { team: _t, ...rest } = r;
      return { ...rest, url: `${ctx.origin}/contacts/companies/${id}` };
    },
  },
];

