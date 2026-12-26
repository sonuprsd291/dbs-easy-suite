// The MCP tools, called the way an assistant does: over the /api/mcp handler, against a fresh database with every app on.
import { after, before, mock, test } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

(globalThis as Record<string, unknown>).AsyncLocalStorage = AsyncLocalStorage;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-"));
process.env.DB_PATH = path.join(dir, "t.db");
process.env.APP_URL = "https://crm.example.com";
// A fresh install has no licence, so every app is locked. Stand in for the signature check, in this process only
process.env.LICENCE_PRIVATE_KEY = crypto.generateKeyPairSync("ed25519").privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
mock.method(crypto, "verify", () => true);
after(() => fs.rmSync(dir, { recursive: true, force: true }));

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const APPS = ["core", "crm", "invoice", "projects", "accounts", "inventory", "hr", "email", "calendar", "repair", "bottling"];
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};
let rpc: (as: string, method: string, params?: object) => Promise<Json>;
let route: (as: string, handler: unknown, p: string, opts?: object) => Promise<Json>;
let setModules: (m: string[]) => void;

/** Calls a tool that must work */
async function call(name: string, args: object = {}, as = "admin"): Promise<Json> {
  const r = await rpc(as, "tools/call", { name, arguments: args });
  assert.ok(r.result && !r.result.isError, `${name}: ${r.error?.message ?? r.result?.content[0].text}`);
  return JSON.parse(r.result.content[0].text);
}
/** Calls a tool that must refuse, and gives back why */
async function refused(name: string, args: object = {}, as = "admin"): Promise<string> {
  const r = await rpc(as, "tools/call", { name, arguments: args });
  assert.ok(r.error || r.result.isError, `${name} should have been refused`);
  const why = r.error?.message ?? r.result.content[0].text;
  assert.doesNotMatch(why, /Something went wrong/, name);
  return why;
}
const tools = async (as = "admin") => ((await rpc(as, "tools/list")).result.tools as Json[]).map((t) => t.name as string);
const day = (n = 0) => new Date(Date.now() + 330 * 60000 + n * 864e5).toISOString().slice(0, 10);

before(async () => {
  const { default: db } = await import("../lib/db");
  const { createPersonalToken } = await import("../lib/api-tokens");
  const { handleMcp } = await import("../lib/mcp/server");
  const { caller } = await import("../lib/mcp/call");
  const { NextRequest } = await import("next/server");
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
  // Next's connection() and after() only work inside a request, so stand in for one
  const inRequest = <T>(fn: () => T): T => workAsyncStorage.run({ route: "/api/mcp", forceStatic: true, afterContext: { after: (t: unknown) => void (typeof t === "function" ? t() : t) } } as never,
    () => workUnitAsyncStorage.run({ type: "request", phase: "action" } as never, fn));

  setModules = (m) => db.settings.set("modules.enabled", JSON.stringify(m));
  setModules(APPS);
  const admin = db.user.create({ name: "Asha Admin", email: "asha@example.com", passwordHash: "x", role: "admin" });
  const member = db.user.create({ name: "Mohan Member", email: "mohan@example.com", passwordHash: "x", role: "user", apps: ["crm", "projects", "hr", "inventory", "accounts", "calendar"] });
  const tech = db.user.create({ name: "Tara Tech", email: "tara@example.com", passwordHash: "x", role: "user", apps: ["crm"], appRoles: { crm: "technician" } });
  ids.admin = admin.id; ids.member = member.id; ids.tech = tech.id; ids.reader = admin.id;
  tokens.tech = createPersonalToken(tech.id, "t", "write").token;
  tokens.admin = createPersonalToken(admin.id, "t", "write").token;
  tokens.member = createPersonalToken(member.id, "t", "write").token;
  tokens.reader = createPersonalToken(admin.id, "t", "read").token;

  let sent = 0, ip = 0;
  rpc = async (as, method, params = {}) => {
    if (++sent % 100 === 0) { ip++; tokens[as] = createPersonalToken(ids[as], `t${ip}`, as === "reader" ? "read" : "write").token; } // stay under the per-token limit
    const req = new NextRequest("https://crm.example.com/api/mcp", { method: "POST", headers: { authorization: `Bearer ${tokens[as]}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    return (await inRequest(() => handleMcp(req))).json();
  };
  route = async (as, handler, p, opts = {}) => {
    const r = await inRequest(() => caller(db.user.findById(ids[as])!, "https://crm.example.com")(handler as never, p, opts));
    assert.ok(r.ok, `${p}: ${JSON.stringify(r.data)}`);
    return r.data as Json;
  };
});

test("tools follow the apps that are on, the person's access and the connection's scope", async () => {
  const all = await tools();
  assert.equal(new Set(all).size, all.length, "names are unique");
  for (const t of ["list_projects", "list_calendar", "list_staff", "accounts_report", "search_items", "list_emails", "list_repair_jobs", "plant_summary", "read_team_chat", "billing_summary"]) assert.ok(all.includes(t), t);
  const reader = await tools("reader");
  for (const t of ["create_project", "record_stock", "add_expense", "send_team_message", "cancel_event"]) assert.ok(all.includes(t) && !reader.includes(t), t);
  assert.match(await refused("record_stock", {}, "reader"), /read-only/i);
  const member = await tools("member");
  assert.ok(!member.includes("list_emails") && !member.includes("billing_summary") && member.includes("list_projects"));
  setModules(["core", "crm"]);
  const few = await tools();
  assert.ok(!few.some((t) => ["list_projects", "list_calendar", "list_staff", "accounts_report", "search_items", "list_emails", "list_repair_jobs", "plant_summary", "billing_summary"].includes(t)));
  assert.ok(few.includes("search_leads") && few.includes("read_team_chat"));
  setModules(APPS);
  assert.ok(all.includes("list_work_orders"));
});

test("projects: create, move, comment, log time", async () => {
  const p = await call("create_project", { name: "Website", billing_type: "fixed", due_date: day(30) });
  const t = await call("create_project_task", { title: "Home page", project_id: p.id, assignee: "Mohan Member", due_date: day(-1), priority: "high", checklist: ["Copy", "Photos"] });
  assert.equal(t.assigneeName, "Mohan Member");
  assert.equal((await call("list_project_tasks", { project_id: p.id, overdue: true })).total, 1);
  assert.equal((await call("list_project_tasks", { assignee: "Asha Admin" })).total, 0);
  const u = await call("update_project_task", { task_id: t.id, stage: "Done", comment: "Shipped" });
  assert.match(u.stage, /done/i); assert.ok(u.completedAt);
  const full = await call("get_project_task", { task_id: t.id });
  assert.equal(full.comments[0].text, "Shipped"); assert.equal(full.checklist.length, 2);
  await call("log_project_time", { project_id: p.id, minutes: 90, task_id: t.id });
  const g = await call("get_project", { project_id: p.id });
  assert.equal(g.minutes_logged, 90); assert.equal(g.tasks.length, 1);
  assert.match(await refused("update_project_task", { task_id: t.id, stage: "Nowhere" }), /Choose from/);
  await refused("get_project", { project_id: "../../team" });
  assert.equal((await call("update_project", { project_id: p.id, status: "completed" })).status, "completed");
  assert.equal((await call("projects_overview")).activeProjects, 0);
});

test("calendar: events are made and moved, but nothing that emails a customer", async () => {
  const e = await call("create_event", { title: "Review", start: `${day(1)}T10:00:00+05:30`, attendees: ["Mohan Member"] });
  assert.equal(Date.parse(e.endAt) - Date.parse(e.startAt), 30 * 60000);
  const moved = await call("update_event", { event_id: e.id, start: `${day(2)}T12:00:00+05:30` });
  assert.equal(Date.parse(moved.endAt) - Date.parse(moved.startAt), 30 * 60000);
  assert.equal((await call("answer_invite", { event_id: e.id, response: "yes" }, "member")).answered, "yes");
  const list = await call("list_calendar", { from: day(), to: day(5) });
  assert.ok(list.items.some((i: Json) => i.eventId === e.id && i.people.includes("Asha Admin")));
  const off = await call("create_event", { title: "Offsite", start: day(3) });
  assert.equal(off.allDay, true);
  const cal = await import("../app/api/cal/events/route");
  const guest = await route("admin", cal.POST, "/api/cal/events", { method: "POST", body: { title: "Demo", startAt: `${day(1)}T15:00:00+05:30`, endAt: `${day(1)}T16:00:00+05:30`, guestName: "Kiran", guestEmail: "kiran@example.org" } });
  assert.match(await refused("cancel_event", { event_id: guest.event.id }), /emails the customer/);
  assert.equal((await call("cancel_event", { event_id: e.id })).cancelled, true);
  await refused("get_event", { event_id: e.id });
});

test("HR: attendance, leave and pay in rupees, without IDs or bank details", async () => {
  const staffRoute = await import("../app/api/hr/staff/route");
  const s = (await route("admin", staffRoute.POST, "/api/hr/staff", { method: "POST", body: { name: "Mohan Member", userId: ids.member, joinedOn: "2024-01-01", pan: "ABCDE1234F", bankAccount: "998877665544", ifsc: "HDFC0001234", uan: "100200300400", aadhaarLast4: "4321", salary: { basic: 30000, hra: 12000, allowances: [{ name: "Travel", amount: 1500.5 }] } } })).employee;
  assert.equal((await call("list_staff"))[0].monthly_salary_rupees, 43500.5);
  const one = await call("get_staff_member", { staff: "Mohan Member" });
  assert.equal(one.salary_rupees.basic, 30000);
  assert.equal(one.salary_rupees.allowances[0].amount, 1500.5);
  for (const secret of ["ABCDE1234F", "998877665544", "HDFC0001234", "100200300400", "4321", s.punchToken].filter(Boolean)) assert.ok(!JSON.stringify(one).includes(secret), secret);
  assert.equal((await call("mark_attendance", { staff: "Mohan Member", date: day(), status: "present", in_time: "09:30", out_time: "18:30" })).marked, true);
  assert.match(await refused("mark_attendance", { staff: "Mohan Member", date: day(1), status: "present" }), /hasn't come/);
  assert.equal((await call("attendance_today")).counts.in, 1);
  assert.equal((await call("attendance_register")).people[0].name, "Mohan Member");
  // The member sees their own HR only
  assert.equal((await call("my_hr", {}, "member")).employee.name, "Mohan Member");
  await refused("list_staff", {}, "member"); await refused("get_staff_member", { staff: s.id }, "member"); await refused("payroll_summary", {}, "member");
  const type = (await call("my_hr", {}, "member")).balances[0];
  const l = await call("request_leave", { type: type.id ?? type.typeId, from: day(4), reason: "Family" }, "member");
  assert.equal(l.status, "pending");
  await refused("decide_leave", { leave_id: l.id, decision: "approved" }, "member");
  assert.equal((await call("decide_leave", { leave_id: l.id, decision: "approved" })).status, "approved");
  assert.equal((await call("list_leave", { status: "approved" }))[0].name, "Mohan Member");
  const pay = await import("../app/api/hr/payroll/route");
  const run = (await route("admin", pay.POST, "/api/hr/payroll", { method: "POST", body: { month: day().slice(0, 7) } })).run;
  const month = await call("payroll_summary", { month: day().slice(0, 7) });
  assert.equal(month.staff, 1); assert.equal(month.net_rupees, run.totals.net / 100); assert.equal(month.payslips[0].net_rupees, run.totals.net / 100);
  assert.ok(!JSON.stringify(month).includes("998877665544"));
  assert.equal((await call("get_payslip", { payslip_id: month.payslips[0].id })).gross_rupees, run.totals.gross / 100);
});

test("accounts: an expense goes in and every report reads in rupees", async () => {
  const chart = await call("list_chart_of_accounts");
  const cash = chart.find((a: Json) => a.sub === "cash"), cat = chart.find((a: Json) => a.type === "expense" && a.sub === "expense");
  const v = await call("create_vendor", { name: "Paper Mart", phone: "+91 90000 11111" });
  assert.match(await refused("add_expense", { items: [{ description: "Paper", account: cat.name, amount_rupees: 1000 }] }), /paid from/);
  const e = await call("add_expense", { vendor: "Paper Mart", paid_from: cash.name, items: [{ description: "Paper", account: cat.name, amount_rupees: 1000.5 }] });
  assert.equal(e.total_rupees, 1000.5); assert.equal(e.status, "paid");
  const b = await call("add_expense", { kind: "bill", vendor: v.id, bill_no: "PM-7", due_date: day(), items: [{ description: "Ink", account: cat.id, amount_rupees: 2000 }] });
  assert.equal(b.due_rupees, 2000); assert.equal(b.vendorName, "Paper Mart");
  assert.equal((await call("list_bills", { kind: "bill" })).total, 1);
  const got = await call("get_bill", { bill_id: e.id });
  assert.equal(got.items[0].amount_rupees, 1000.5); assert.equal(got.payments[0].amount_rupees, 1000.5);
  await refused("add_expense", { paid_from: cash.id, items: [{ description: "x", account: cat.id, amount_rupees: "abc" }] });
  const pl = await call("accounts_report", { report: "profit_and_loss" });
  assert.equal(pl.totalExpenses_rupees, 3000.5); assert.equal(pl.netProfit_rupees, -3000.5); assert.equal(pl.expenses[0].amount_rupees, 3000.5);
  const tb = await call("accounts_report", { report: "trial_balance" });
  assert.equal(tb.debit_rupees, tb.credit_rupees);
  assert.equal((await call("accounts_report", { report: "payables" })).total_rupees, 2000);
  assert.equal((await call("accounts_report", { report: "vendor_balances" })).rows[0].balance_rupees, 2000);
  assert.equal((await call("accounts_report", { report: "purchases" })).byVendor[0].total_rupees, 3000.5);
  assert.equal((await call("accounts_report", { report: "cash_flow" })).closing_rupees, -1000.5);
  const led = await call("account_ledger", { account: cash.id });
  assert.equal(led.closing_rupees, -1000.5); assert.equal(led.entries[0].credit_rupees, 1000.5);
  const sum = await call("accounts_summary");
  assert.equal(sum.expenses_rupees, 3000.5); assert.equal(sum.payables.total_rupees, 2000); assert.equal(sum.payables.count, 1);
  assert.equal((await call("list_payments", { direction: "made" })).payments[0].amount_rupees, 1000.5);
  assert.match(await refused("accounts_report", { report: "constructor" }), /Unknown report/);
  await refused("accounts_report", { report: "profit_and_loss" }, "member");
});

test("inventory: stock moves, a purchase order is drafted and received, costs stay hidden from store staff", async () => {
  const i = await call("create_item", { name: "Bolt M8", sku: "B8", price_rupees: 12.5, cost_rupees: 7.25, gst_rate: 18, reorder_level: 50 });
  assert.equal(i.price_rupees, 12.5); assert.equal(i.cost_rupees, 7.25);
  await call("record_stock", { kind: "in", lines: [{ item_id: i.id, qty: 40 }] });
  const s = await call("search_items", { query: "bolt", low_only: true });
  assert.equal(s.items[0].qty, 40); assert.equal(s.items[0].stock_value_rupees, 290);
  assert.ok((await call("reorder_list")).some((x: Json) => x.id === i.id && x.costRate_rupees === 7.25));
  await refused("record_stock", { kind: "transfer", lines: [{ item_id: i.id, qty: 1 }] });
  const po = await call("create_purchase_order", { supplier: "Paper Mart", lines: [{ item_id: i.id, qty: 100, rate_rupees: 7, gst_rate: 18 }] });
  assert.equal(po.status, "draft"); assert.equal(po.subtotal_rupees, 700); assert.equal(po.total_rupees, 826); assert.equal(po.lines[0].gstRate, 18);
  const one = await import("../app/api/inventory/purchases/[id]/route");
  await route("admin", one.PATCH, `/api/inventory/purchases/${po.id}`, { method: "PATCH", params: { id: po.id }, body: { status: "ordered" } });
  assert.equal((await call("receive_purchase_order", { order_id: po.id })).order_status, "received");
  assert.equal((await call("get_item", { item_id: i.id })).qty, 140);
  assert.equal((await call("list_purchase_orders", { status: "received" })).orders[0].lines[0].received, 100);
  assert.equal((await call("inventory_summary")).tracked, 1);
  const seen = await call("search_items", {}, "member");
  assert.ok(!("cost_rupees" in seen.items[0]) && !("stock_value_rupees" in seen.items[0]));
  for (const [t, a] of [["get_item", { item_id: i.id }], ["list_stock_movements", {}], ["inventory_summary", {}], ["reorder_list", {}], ["list_purchase_orders", {}]] as const) {
    const r = await rpc("member", "tools/call", { name: t, arguments: a });
    assert.ok(!/costRate|cost_rupees|subtotal|"value/.test(r.result.content[0].text), t);
  }
});

test("billing: amounts, a quote turned into a draft invoice, GST report", async () => {
  const one = await import("../app/api/invoices/[id]/status/route"), settings = await import("../app/api/invoices/settings/route");
  await route("admin", settings.PUT, "/api/invoices/settings", { method: "PUT", body: { name: "Asha Works", gstin: "27AAPFU0939F1ZV", address: "Pune" } });
  const q = await call("create_draft_document", { type: "quote", customer_name: "Acme", items: [{ description: "Design", qty: 2, rate_rupees: 500, gst_rate: 18 }] });
  const inv = await call("convert_quote", { quote_id: q.id });
  assert.equal(inv.status, "draft"); assert.ok(inv.total_rupees >= 1000);
  assert.equal((await call("billing_summary")).drafts, 1);
  await route("admin", one.POST, `/api/invoices/${inv.invoice_id}/status`, { method: "POST", params: { id: inv.invoice_id }, body: { status: "sent" } });
  assert.equal((await call("billing_summary")).outstanding_rupees, inv.total_rupees);
  for (const section of ["register", "b2b", "b2cl", "advances"]) {
    const g = await call("gst_sales_report", { from: day(-1), to: day(1), section });
    assert.equal(g.totals.total_rupees, inv.total_rupees); assert.equal(g.totals.count, 1); assert.ok(section in g);
    if (section === "register") assert.equal(g.register[0].total_rupees, inv.total_rupees);
  }
  assert.equal((await call("accounts_report", { report: "receivables" })).total_rupees, inv.total_rupees);
});

test("email: reading leaves it unread, campaigns stay drafts, nothing goes out", async () => {
  const { mailboxes, threads, messages, edb } = await import("../lib/email-db");
  const m = mailboxes.create({ name: "Sales", address: "sales@example.com", smtpHost: "127.0.0.1", username: "u", password: "mailbox-secret" } as never);
  const t = threads.create(m.id, "kiran@example.org", "Kiran", "Price?", new Date().toISOString());
  messages.add(t, { messageId: "<1@x>", inReplyTo: null, refs: null, direction: "inbound", fromAddr: "kiran@example.org", fromName: "Kiran", toAddr: m.address, cc: null, subject: "Price?", text: null, html: "<p>How much for <b>ten</b>?</p>", uid: 1, sentBy: null, status: "received", error: null, kind: "mail", createdAt: new Date().toISOString() });
  const list = await call("list_emails");
  assert.equal(list.emails[0].unread, true); assert.ok(!JSON.stringify(list).includes("mailbox-secret"));
  const r = await call("read_email", { email_id: t.id });
  assert.match(r.messages[0].text, /How much for ten\?/);
  assert.equal(threads.get(t.id)!.unread, 1, "still unread");
  const { GET } = await import("../app/api/email/threads/[id]/route");
  await route("admin", GET, `/api/email/threads/${t.id}`, { params: { id: t.id } });
  assert.equal(threads.get(t.id)!.unread, 0, "opening it in the app marks it read");
  assert.equal((await call("update_email", { email_id: t.id, assign_to: "me", status: "closed" })).assigned_to, "Asha Admin");
  const c = await call("save_campaign_draft", { name: "Diwali", subject: "Offer", body_html: "<p>Hello</p>", mailbox: "Sales" });
  assert.equal(c.status, "draft");
  assert.equal((await call("save_campaign_draft", { campaign_id: c.id, subject: "Better offer" })).subject, "Better offer");
  edb().prepare("UPDATE EmailCampaign SET status = 'scheduled' WHERE id = ?").run(c.id);
  assert.match(await refused("save_campaign_draft", { campaign_id: c.id, subject: "Oops" }), /not a draft/);
  assert.equal((await call("list_campaigns"))[0].subject, "Better offer");
});

test("repair: job details are updated in rupees without messaging the customer", async () => {
  const { getDb } = await import("../lib/db");
  const lead = await call("create_lead", { name: "Ravi", phone: "+91 90000 22222" });
  const jobs = await import("../app/api/repair/jobs/route");
  const j = await route("admin", jobs.POST, "/api/repair/jobs", { method: "POST", body: { leadId: lead.id, model: "X1", issue: "No display" } });
  const queued = () => (getDb().prepare("SELECT COUNT(*) n FROM RepairOutbox").get() as { n: number }).n;
  const before = queued();
  const u = await call("update_repair_job", { job_id: j.id, diagnosis: "Panel", estimate_rupees: 4500, technician: "Tara Tech" });
  assert.equal(u.estimate_rupees, 4500); assert.equal(u.technicianName, "Tara Tech");
  assert.equal(queued(), before);
  const got = await call("get_repair_job", { job_id: j.id });
  assert.equal(got.diagnosis, "Panel");
  const { repairDb } = await import("../lib/packs/repair/db");
  assert.ok(!JSON.stringify(got).includes(repairDb.get(j.id)!.publicToken));
  assert.equal((await call("list_repair_jobs", { technician: "me" }, "tech")).total, 1);
  assert.equal((await call("list_repair_jobs", { technician: "unassigned" })).total, 0);
  assert.equal((await call("repair_summary")).open, 1);
  assert.equal((await call("update_repair_job", { job_id: j.id, work: "Panel changed" }, "tech")).work, "Panel changed");
  assert.match(await refused("update_repair_job", { job_id: j.id, estimate_rupees: 1 }, "tech"), /Technicians/);
});

test("plant: an order is drafted and shows in the reports", async () => {
  const { brands, packs, products } = await import("../lib/packs/bottling/db");
  const brand = brands.save({ name: "Aqua", party: "Aqua Foods", kind: "client" }) as Json, pack = packs.create({ name: "12 per box", perBox: 12 }) as Json;
  const p = products.create({ brandId: brand.id, sizeMl: 500, packId: pack.id }) as Json;
  const o = await call("create_plant_order", { client: "Aqua Foods", product: p.name, quantity: 1200, rate_rupees: 6.5, required_date: day(10) });
  assert.equal(o.status, "draft"); assert.equal(o.rate_rupees, 6.5); assert.equal(o.quantity, 1200);
  const list = await call("list_plant_orders", { client: "aqua" });
  assert.equal(list.total, 1); assert.equal(list.orders[0].product, p.name); assert.equal(list.orders[0].progress.orderedBoxes, 100);
  assert.equal((await call("get_plant_order", { order_id: o.id })).ref, o.ref);
  for (const report of ["production", "wastage", "reconciliation", "client", "orders", "dispatch", "grn"]) await call("plant_report", { report });
  assert.match(await refused("plant_report", { report: "trace", batch: "nope" }), /batch/);
});

test("team chat: a message reaches the right person, and reading doesn't clear it", async () => {
  await call("send_team_message", { to: "Mohan Member", text: "Can you call Ravi?" });
  await call("send_team_message", { to: "team", text: "Lunch at 1" });
  for (let i = 0; i < 2; i++) assert.deepEqual((await call("read_team_chat", {}, "member")).unread.map((u: Json) => u.chat), ["Team room", "Asha Admin"]);
  assert.equal((await call("read_team_chat", { with: "Asha Admin" }, "member")).messages[0].body, "Can you call Ravi?");
  assert.match(await refused("send_team_message", { to: "Moh", text: "x" }), /Unknown teammate/);
});

test("every look-up tool works with no arguments, or says what's missing", async () => {
  for (const t of (await rpc("admin", "tools/list")).result.tools as Json[]) {
    const r = await rpc(t.annotations.readOnlyHint ? "reader" : "admin", "tools/call", { name: t.name, arguments: {} });
    assert.doesNotMatch(r.result.content[0].text, /Something went wrong|Request failed/, t.name);
    if (t.annotations.readOnlyHint && !t.inputSchema.required?.length) assert.ok(!r.result.isError, `${t.name}: ${r.result.content[0].text}`);
  }
});
