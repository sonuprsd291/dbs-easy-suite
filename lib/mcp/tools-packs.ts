/**
 * MCP tools: the industry packs (Repair Service inside the CRM, Private Label Plant inside Inventory).
 * Booking in a device or changing a job's status can message the customer on WhatsApp, so both stay in the app.
 */
import * as jobsRoute from "@/app/api/repair/jobs/route";
import * as jobRoute from "@/app/api/repair/jobs/[id]/route";
import * as repairSummaryRoute from "@/app/api/repair/summary/route";
import * as plantMetaRoute from "@/app/api/bottling/meta/route";
import * as plantDashboardRoute from "@/app/api/bottling/dashboard/route";
import * as plantOrdersRoute from "@/app/api/bottling/orders/route";
import * as plantOrderRoute from "@/app/api/bottling/orders/[id]/route";
import * as plantReportsRoute from "@/app/api/bottling/reports/route";
import * as plantRunsRoute from "@/app/api/bottling/runs/route";
import { S, ToolError, byName, must, num, omit, paise, pick, rupees, str, top, userId, type Ctx, type Row, type Tool } from "./kit";

type Named = { id: string; name: string };
/** Repair amounts are kept in rupees already */
const jobOut = (ctx: Ctx, j: Row) => ({
  ...pick(j, ["id", "code", "leadId", "deviceType", "brand", "model", "serial", "issue", "status", "technicianName", "customer", "branch", "serviceType", "slotDate", "slot", "urgent", "promisedAt", "receivedAt", "readyAt", "deliveredAt", "warranty"]),
  estimate_rupees: j.estimate, invoice: j.invoice ? { ...pick(j.invoice as Row, ["id", "number", "status"]), total_rupees: (j.invoice as Row).total, paid_rupees: (j.invoice as Row).paid } : null, url: `${ctx.origin}/crm/repair/${j.id}`,
});
const jobDetail = (ctx: Ctx, j: Row) => ({ ...jobOut(ctx, j), ...pick(j, ["diagnosis", "work", "accessories", "condition", "power", "liquid", "physical", "warrantyDays", "paymentMode"]), diagnostic_charge_rupees: j.diagCharge,
  parts: ((j.parts ?? []) as Row[]).map((p) => ({ ...pick(p, ["kind", "name", "qty", "warrantyDays"]), rate_rupees: p.rate })) });

type PlantMeta = { prices: boolean; plants: Named[]; products: (Named & Row)[] };
const plantMeta = async (ctx: Ctx) => must(await ctx.call(plantMetaRoute.GET, "/api/bottling/meta")) as PlantMeta;
const plantId = (m: PlantMeta, v: unknown) => (str(v) ? byName(m.plants, str(v), "plant").id : undefined);
const orderOut = (m: PlantMeta, o: Row) => ({ ...pick(o, ["id", "ref", "date", "party", "status", "deliverTo", "materialBy", "requiredDate", "notes"]), quantity: o.bottles, product: m.products.find((p) => p.id === o.productId)?.name, plant: m.plants.find((p) => p.id === o.locationId)?.name,
  ...(m.prices ? { rate_rupees: rupees(Number(o.rate)) } : {}) });
const PERIOD = { plant: S.str("Plant name or id (default all the person's plants)"), from: S.str("Start date YYYY-MM-DD (default the start of this month)"), to: S.str("End date YYYY-MM-DD (default today)") };

export const PACK_TOOLS: Tool[] = [
  // ── Repair Service ────────────────────────────────────────────────────
  {
    name: "repair_summary", title: "Repair summary", app: "repair", readOnly: true,
    description: "Repair work at a glance: open jobs by status, booked in and promised today, overdue, unassigned, ready, not billed yet, money to collect, and each technician's load.",
    input: S.obj({}),
    run: async (ctx) => { const { due, ...r } = must(await ctx.call(repairSummaryRoute.GET, "/api/repair/summary")) as Row; return { ...r, due_rupees: due }; },
  },
  {
    name: "list_repair_jobs", title: "List repair jobs", app: "repair", readOnly: true,
    description: "Repair jobs the person can see: device, problem, status, technician, customer and promised date.",
    input: S.obj({ status: S.str("open (default), all, or a status id such as received, repair, ready, delivered"), technician: S.str("\"me\", \"unassigned\", or a technician's name or id"), lead_id: S.str("Only this customer's devices"), query: S.str("Match the job number, device, serial, problem or customer"), limit: S.limit(50, 200) }),
    run: async (ctx, a) => {
      const all = () => ctx.call(jobsRoute.GET, "/api/repair/jobs", { query: { status: "open" } }).then(must) as Promise<{ technicians: Named[] }>;
      const nobody = ["unassigned", "none"].includes(str(a.technician));
      const tech = str(a.technician) && !nobody ? userId(ctx, str(a.technician) === "me" ? [] : (await all()).technicians, str(a.technician)) ?? undefined : undefined;
      const r = must(await ctx.call(jobsRoute.GET, "/api/repair/jobs", { query: { status: str(a.status) || (a.lead_id ? "all" : "open"), tech, leadId: str(a.lead_id), q: str(a.query) } })) as { jobs: Row[] };
      const t = top(nobody ? r.jobs.filter((j) => !j.technicianName) : r.jobs, a.limit, 50, 200);
      return { total: t.total, jobs: t.rows.map((j) => jobOut(ctx, j)) };
    },
  },
  {
    name: "get_repair_job", title: "Get a repair job", app: "repair", readOnly: true,
    description: "One repair job in full: diagnosis, work done, parts and services, charges, dates and invoice.",
    input: S.obj({ job_id: S.str("The job's id") }, ["job_id"]),
    run: async (ctx, a) => { const id = str(a.job_id); return jobDetail(ctx, (must(await ctx.call(jobRoute.GET, `/api/repair/jobs/${id}`, { params: { id } })) as { job: Row }).job); },
  },
  {
    name: "update_repair_job", title: "Update a repair job", app: "repair", readOnly: false,
    description: "Record the diagnosis, work done, estimate, promised date or technician on a repair job. The status is changed in the app, because that can message the customer. Technicians can change only the diagnosis and work done.",
    input: S.obj({ job_id: S.str("The job's id"), diagnosis: S.str("What's wrong"), work: S.str("Work done"), issue: S.str("The problem as the customer described it"), estimate_rupees: S.num("Estimate in rupees"), promised_at: S.str("Promised by, ISO date-time"), technician: S.str("Technician's name or id, or \"unassigned\"") }, ["job_id"]),
    run: async (ctx, a) => {
      const id = str(a.job_id), body: Row = {};
      for (const k of ["diagnosis", "work", "issue"]) if (a[k] !== undefined) body[k] = str(a[k]);
      if (a.estimate_rupees !== undefined) { paise(a.estimate_rupees, "Estimate"); body.estimate = num(a.estimate_rupees); }
      if (a.promised_at !== undefined) body.promisedAt = str(a.promised_at) || null;
      const cur = must(await ctx.call(jobRoute.GET, `/api/repair/jobs/${id}`, { params: { id } })) as { technicians: Named[]; role: string };
      if (cur.role === "technician" && Object.keys({ ...body, ...(a.technician !== undefined ? { technician: 1 } : {}) }).some((k) => k !== "diagnosis" && k !== "work")) throw new ToolError("Technicians can change only the diagnosis and work done");
      if (a.technician !== undefined) body.technicianId = userId(ctx, cur.technicians, str(a.technician));
      if (!Object.keys(body).length) throw new ToolError("Nothing to change");
      const j = must(await ctx.call(jobRoute.PATCH, `/api/repair/jobs/${id}`, { method: "PATCH", params: { id }, body })) as Row;
      return { updated: true, changed: Object.keys(body), ...jobDetail(ctx, j) };
    },
  },

  // ── Private Label Plant ───────────────────────────────────────────────
  {
    name: "plant_summary", title: "Plant summary", app: "bottling", readOnly: true,
    description: "The plant at a glance: production, wastage, dispatch and open orders for a period, plus current material stock (with what's reserved, days of cover and shortages) and finished goods.",
    input: S.obj(PERIOD),
    run: async (ctx, a) => {
      const m = await plantMeta(ctx);
      const r = must(await ctx.call(plantDashboardRoute.GET, "/api/bottling/dashboard", { query: { plant: plantId(m, a.plant), from: str(a.from), to: str(a.to) } })) as Row;
      return pick(r, ["from", "to", "plants", "terms", "kpi", "blocks", "fg", "tracker", "pending"]);
    },
  },
  {
    name: "list_plant_orders", title: "List plant orders", app: "bottling", readOnly: true,
    description: "Client orders with how much is packed and dispatched, and whether the materials are ready.",
    input: S.obj({ status: S.str("open, or one status", { enum: ["open", "draft", "confirmed", "ready", "production", "packed", "part_dispatched", "dispatched", "closed", "cancelled"] }), client: S.str("Match the client's name"), limit: S.limit(50, 200) }),
    run: async (ctx, a) => {
      const [r, m] = await Promise.all([ctx.call(plantOrdersRoute.GET, "/api/bottling/orders", { query: { status: str(a.status) } }).then(must) as Promise<{ orders: Row[] }>, plantMeta(ctx)]);
      const q = str(a.client).toLowerCase(), t = top(q ? r.orders.filter((o) => String(o.party).toLowerCase().includes(q)) : r.orders, a.limit, 50, 200);
      return { total: t.total, orders: t.rows.map((o) => ({ ...orderOut(m, o), progress: pick(o.track as Row, ["orderedBoxes", "packed", "dispatched", "pendingBottles", "late"]), materials_ready: o.ready })) };
    },
  },
  {
    name: "get_plant_order", title: "Get a plant order", app: "bottling", readOnly: true,
    description: "One client order with its progress, material check, production runs and dispatches.",
    input: S.obj({ order_id: S.str("The order's id") }, ["order_id"]),
    run: async (ctx, a) => {
      const id = str(a.order_id);
      const [r, m] = await Promise.all([ctx.call(plantOrderRoute.GET, `/api/bottling/orders/${id}`, { params: { id } }).then(must) as Promise<{ order: Row } & Record<string, unknown>>, plantMeta(ctx)]);
      return { ...orderOut(m, r.order), progress: r.track, materials: omit(r.check, ["costRate", "rate"]), runs: (r.runs as Row[]).map((x) => pick(x, ["id", "number", "date", "batchNo", "filled", "boxes", "rejected", "status"])), dispatches: (r.dispatches as Row[]).map((x) => pick(x, ["id", "challan", "date", "boxes", "damaged", "vehicle", "invoiceNo", "status"])) };
    },
  },
  {
    name: "create_plant_order", title: "Draft a plant order", app: "bottling", readOnly: false,
    description: "Create a DRAFT client order. A person confirms it in the app, which reserves materials and raises purchase orders.",
    input: S.obj({ client: S.str("The client (party)"), product: S.str("Product name or id"), quantity: S.int("Quantity in units (bottles), not boxes", { minimum: 1 }), plant: S.str("Plant name or id (needed when there's more than one)"), rate_rupees: S.num("Rate per unit in rupees"), required_date: S.str("Needed by, YYYY-MM-DD"), deliver_to: S.str("Delivery address"), notes: S.str("Notes") }, ["client", "product", "quantity"]),
    run: async (ctx, a) => {
      const m = await plantMeta(ctx);
      if (!str(a.plant) && m.plants.length !== 1) throw new ToolError(`Say which plant: ${m.plants.map((p) => p.name).join(", ")}`);
      const r = must(await ctx.call(plantOrdersRoute.POST, "/api/bottling/orders", { method: "POST", body: { party: str(a.client), productId: byName(m.products, str(a.product), "product").id, bottles: num(a.quantity), locationId: plantId(m, a.plant) ?? m.plants[0].id,
        rate: a.rate_rupees === undefined ? undefined : paise(a.rate_rupees, "Rate"), requiredDate: str(a.required_date) || undefined, deliverTo: str(a.deliver_to) || undefined, notes: str(a.notes) || undefined } })) as { order: Row; warning: string | null };
      return { created: true, ...orderOut(m, r.order), ...(r.warning ? { warning: r.warning } : {}) };
    },
  },
  {
    name: "list_production_runs", title: "Production runs", app: "bottling", readOnly: true,
    description: "Production entries with batch, quantity filled, boxes, rejects, wastage, quality check and approval.",
    input: S.obj({ status: S.str("Status", { enum: ["pending", "approved", "reversed", "discarded"] }), from: S.str("Start date YYYY-MM-DD"), to: S.str("End date YYYY-MM-DD"), limit: S.limit(50, 200) }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(plantRunsRoute.GET, "/api/bottling/runs", { query: { status: str(a.status), from: str(a.from), to: str(a.to) } })) as { runs: Row[] };
      const t = top(r.runs, a.limit, 50, 200);
      return { total: t.total, runs: t.rows };
    },
  },
  {
    name: "plant_report", title: "Plant report", app: "bottling", readOnly: true,
    description: "A plant report for a period: production, wastage, material reconciliation, client material statement, orders, dispatch, goods inward (grn), or trace a batch from its materials to where it was sent.",
    input: S.obj({ report: S.str("Which report", { enum: ["production", "wastage", "reconciliation", "client", "orders", "dispatch", "grn", "trace"] }), ...PERIOD, client: S.str("Only this client, for the client statement"), batch: S.str("Batch number, for a trace") }, ["report"]),
    run: async (ctx, a) => {
      const m = await plantMeta(ctx);
      const r = must(await ctx.call(plantReportsRoute.GET, "/api/bottling/reports", { query: { type: str(a.report), plant: plantId(m, a.plant), from: str(a.from), to: str(a.to), party: str(a.client), batch: str(a.batch) } })) as Row;
      return Array.isArray(r.rows) ? { total: r.rows.length, rows: r.rows.slice(0, 500) } : r;
    },
  },
];
