/**
 * Demo mode: a public showcase install (DEMO_MODE=1).
 *
 * On start, an empty database is filled with a believable business (a solar installer in Pune) across every app,
 * with dates relative to today, so the demo never looks stale. The demo server is reset by wiping its database
 * (deploy/demo/reset.sh), and the next start seeds it again.
 *
 * Visitors sign in with the demo login shown on the login page. Actions that could lock others out, leak data
 * or reach the outside world are refused in proxy.ts (DEMO_BLOCKED).
 */
import db, { getDb } from "@/lib/db";
import { hashPassword } from "@/lib/auth";
import { LICENCE_KEY } from "@/lib/licence";
import * as inv from "@/lib/invoice-db";
import * as pj from "@/lib/projects-db";
import * as invt from "@/lib/inventory-db";
import * as hr from "@/lib/hr-db";
import * as ac from "@/lib/accounts-db";

export const demoMode = () => process.env.DEMO_MODE === "1";

export const demoLogin = () => ({
  email: process.env.DEMO_USER_EMAIL || "demo@digitalbrandingstudio.com",
  password: process.env.DEMO_USER_PASSWORD || "Demo@12345",
  /** Where the demo's "Get this for your business" link goes */
  cta: process.env.DEMO_CTA_URL || "https://digitalbrandingstudio.com/contact",
});

const DEMO_APPS = ["core", "crm", "invoice", "projects", "accounts", "inventory", "hr"];

const DAY = 864e5;
const IST = 5.5 * 3600e3;
/** yyyy-mm-dd in India time, `n` days from today (negative = past) */
const day = (n = 0) => new Date(Date.now() + IST + n * DAY).toISOString().slice(0, 10);
/** An ISO time `n` days ago, at a working hour */
const ago = (n: number, hour = 11) => new Date(Date.parse(day(-n) + "T00:00:00Z") + (hour - 5.5) * 3600e3).toISOString();
const paise = (rupees: number) => Math.round(rupees * 100);

/** Runs on every start in demo mode: seeds an empty database and keeps the licence key in place. */
export function demoStartup() {
  if (!demoMode()) return;
  const key = (process.env.DEMO_LICENCE_KEY || "").trim();
  if (key && db.settings.get(LICENCE_KEY) !== key) db.settings.set(LICENCE_KEY, key);
  if (db.settings.get("demo.seededAt")) return;
  if (db.user.count() > 0 && db.query<{ n: number }>("SELECT COUNT(*) AS n FROM Lead")[0]?.n) return; // a real install: never touch
  try {
    // Each app creates its tables on first use: do that outside the transaction, so a failed seed can't leave
    // an app thinking its tables exist after they were rolled back
    hr.hrDb(); ac.acDb(); ac.accounts.list(); invt.locations.list(); pj.listProjects({ id: "", role: "admin" }); inv.listInvoices({ limit: 1 });
    getDb().transaction(() => {
      seed();
      db.settings.set("demo.seededAt", new Date().toISOString());
    })();
    console.log("[demo] sample business loaded");
  } catch (e) {
    console.error("[demo] seeding failed", e);
  }
}

function seed() {
  // ── business, branding and apps ───────────────────────────────────────────
  const biz: Record<string, string> = {
    "inv.name": "Suryodaya Solar Solutions", "inv.address": "Office 204, Kalpataru Square, Baner Road, Pune 411045",
    "inv.gstin": "27AAKFS4821M1Z3", "inv.state": "Maharashtra", "inv.phone": "+91 98220 41870", "inv.email": "accounts@suryodaya.example",
    "inv.pan": "AAKFS4821M", "inv.bankName": "HDFC Bank", "inv.accountName": "Suryodaya Solar Solutions", "inv.accountNo": "50200061234871",
    "inv.ifsc": "HDFC0001234", "inv.upi": "suryodaya@hdfcbank", "inv.registered": "1", "inv.signatory": "Rohit Kulkarni", "inv.designation": "Partner",
    "inv.terms": "Payment within 15 days. Panels carry a 25-year performance warranty; inverters 5 years.",
    "modules.enabled": JSON.stringify(DEMO_APPS),
  };
  for (const [k, v] of Object.entries(biz)) db.settings.set(k, v);

  // ── team ──────────────────────────────────────────────────────────────────
  const pw = hashPassword(demoLogin().password);
  const unusable = () => hashPassword(crypto.randomUUID() + crypto.randomUUID());
  if (db.user.count() === 0) {
    const email = process.env.ADMIN_EMAIL, password = process.env.ADMIN_PASSWORD;
    if (email && password) db.user.create({ name: process.env.ADMIN_NAME || "Admin", email, passwordHash: hashPassword(password), role: "admin" });
  }
  const me = db.user.findAll().find((u) => u.email.toLowerCase() === demoLogin().email.toLowerCase())
    ?? db.user.create({ name: "Demo Visitor", email: demoLogin().email, passwordHash: pw, role: "admin", title: "Owner" });
  const team = [
    ["Rohit Kulkarni", "rohit@suryodaya.example", "Sales Head"],
    ["Priya Deshmukh", "priya@suryodaya.example", "Sales Executive"],
    ["Imran Shaikh", "imran@suryodaya.example", "Site Engineer"],
    ["Sneha Patil", "sneha@suryodaya.example", "Accounts"],
  ].map(([name, email, title]) => db.user.create({ name, email, passwordHash: unusable(), role: "user", title }));
  const [rohit, priya, imran, sneha] = team;
  const sales = [rohit, priya];

  // ── CRM: leads across the pipeline ────────────────────────────────────────
  const stages = db.stage.findMany();
  const stageId = (id: string) => stages.find((s) => s.id === id)?.id ?? stages[0].id;
  type L = [string, string, string, string, number, string, number, string];
  // name, company, phone, source, value (₹), stage, days ago, campaign
  const leads: L[] = [
    ["Aarav Mehta", "Mehta Residency", "+91 98901 23456", "meta", 185000, "new", 0, "Rooftop Solar – Pune"],
    ["Kavya Joshi", "", "+91 97654 11223", "whatsapp", 92000, "new", 0, ""],
    ["Sanjay Bhosale", "Bhosale Dairy Farm", "+91 98810 77341", "google", 640000, "new", 1, "Solar for Business"],
    ["Neha Gokhale", "", "+91 99223 45810", "form", 120000, "contacted", 2, ""],
    ["Vikram Rao", "Rao Cold Storage", "+91 98500 66129", "google", 1250000, "contacted", 3, "Solar for Business"],
    ["Farah Qureshi", "Qureshi Clinic", "+91 90111 32487", "meta", 210000, "contacted", 4, "Subsidy Offer"],
    ["Anil Wagh", "Wagh Engineering Works", "+91 98228 50193", "manual", 880000, "qualified", 6, ""],
    ["Meera Shah", "Shah Jewellers", "+91 98190 44721", "meta", 265000, "qualified", 8, "Subsidy Offer"],
    ["Harish Nair", "Green Valley Society", "+91 97300 18294", "google", 1850000, "proposal", 10, "Housing Society Solar"],
    ["Pooja Kulkarni", "", "+91 98605 77812", "whatsapp", 145000, "proposal", 12, ""],
    ["Rahul Gupta", "Gupta Textiles", "+91 98220 91734", "google", 960000, "proposal", 15, "Solar for Business"],
    ["Deepa Iyer", "Iyer Residence", "+91 99700 51263", "meta", 175000, "won", 22, "Rooftop Solar – Pune"],
    ["Suresh Jadhav", "Jadhav Hospital", "+91 98231 66420", "manual", 1420000, "won", 30, ""],
    ["Kiran Pawar", "Pawar Hotels", "+91 98902 37718", "google", 720000, "won", 41, "Solar for Business"],
    ["Ritu Malhotra", "", "+91 99604 12890", "meta", 98000, "lost", 18, "Subsidy Offer"],
    ["Ajay Thakur", "Thakur Warehousing", "+91 98500 23671", "google", 1100000, "lost", 26, "Solar for Business"],
    ["Nikhil Sawant", "", "+91 90280 44516", "form", 130000, "new", 0, ""],
    ["Ayesha Khan", "Khan Bakers", "+91 98812 70254", "meta", 230000, "contacted", 5, "Rooftop Solar – Pune"],
  ];
  const made = leads.map(([name, company, phone, source, value, stage, n, campaign], i) => {
    const l = db.lead.create({
      name, company: company || null, phone, email: `${name.split(" ")[0].toLowerCase()}@example.com`, value, stageId: stageId(stage),
      assignedTo: sales[i % 2].id, createdAt: ago(n, 10 + (i % 7)), utmCampaign: campaign || null,
      utmSource: source === "meta" ? "facebook" : source === "google" ? "google" : null, utmMedium: source === "meta" || source === "google" ? "cpc" : null,
    });
    getDb().prepare("UPDATE Lead SET source = ?, updatedAt = ? WHERE id = ?").run(source, ago(Math.max(0, n - 1), 15), l.id);
    if (stage === "lost") db.lead.update(l.id, { lostReason: i % 2 ? "Budget not approved" : "Chose a cheaper installer" });
    return { ...l, stage, n };
  });
  const byName = (n: string) => made.find((l) => l.name === n)!;

  const notes: [string, string, number][] = [
    ["Vikram Rao", "Site visit done. 28 kW on the cold-storage roof, net metering with MSEDCL. Wants a quote with and without battery backup.", 2],
    ["Harish Nair", "Society committee meeting on Saturday. Sent proposal for 40 kW across 3 wings; they asked for the PM Surya Ghar subsidy split.", 9],
    ["Harish Nair", "Committee shortlisted us and one other vendor. Follow up after the AGM.", 4],
    ["Anil Wagh", "Monthly bill ~₹1.1 lakh. Roof is tin shed; needs a structure quote.", 5],
    ["Meera Shah", "Interested in 6 kW. Asked for EMI options through the bank.", 7],
    ["Suresh Jadhav", "PO received. Installation scheduled with Imran's team.", 28],
    ["Rahul Gupta", "Shared ROI sheet: payback in 3.8 years. Decision by month end.", 13],
    ["Ritu Malhotra", "Went with a local installer at a lower price.", 17],
  ];
  for (const [name, body, n] of notes) {
    const nt = db.leadNote.add(byName(name).id, rohit.id, body);
    getDb().prepare("UPDATE LeadNote SET createdAt = ? WHERE id = ?").run(ago(n, 16), nt.id);
  }

  const tasks: [string, string, number, boolean][] = [
    ["Vikram Rao", "Send quote with battery option", 0, false],
    ["Harish Nair", "Call committee secretary after AGM", 1, false],
    ["Anil Wagh", "Book structural survey", 2, false],
    ["Farah Qureshi", "Share subsidy eligibility checklist", -1, false],
    ["Sanjay Bhosale", "First call: understand load and roof area", 0, false],
    ["Meera Shah", "Send EMI options from HDFC", 3, false],
    ["Rahul Gupta", "Follow up on ROI sheet", -2, true],
  ];
  for (const [name, title, n, done] of tasks) {
    const l = byName(name);
    const t = db.task.create({ leadId: l.id, title, dueAt: ago(-n, 11), assigneeId: n <= 0 ? me.id : l.assignedTo ?? rohit.id, createdBy: rohit.id });
    if (done) db.task.update(t.id, { done: true });
  }

  db.lead.update(byName("Vikram Rao").id, { nextFollowUpAt: ago(0, 15) });
  db.lead.update(byName("Farah Qureshi").id, { nextFollowUpAt: ago(0, 12) });
  db.lead.update(byName("Meera Shah").id, { nextFollowUpAt: ago(-2, 11) });

  // WhatsApp inbox: a few chats (shown even without WhatsApp keys; nothing is sent)
  const chats: [string, [string, "inbound" | "outbound", number][]][] = [
    ["Kavya Joshi", [["Hi, I saw your ad. What would a 3 kW system cost for my flat's terrace?", "inbound", 90],
      ["Hello Kavya! A 3 kW on-grid system is about ₹1.85 lakh before the ₹78,000 PM Surya Ghar subsidy. Can we visit your terrace this week?", "outbound", 70],
      ["Yes, Thursday evening works", "inbound", 25]]],
    ["Pooja Kulkarni", [["Received the proposal, thanks. Is the inverter warranty extendable?", "inbound", 300],
      ["Yes, to 10 years for ₹6,500. I've added it to a revised quote.", "outbound", 240]]],
    ["Aarav Mehta", [["Interested in rooftop solar for my bungalow", "inbound", 15]]],
  ];
  for (const [name, msgs] of chats) {
    const l = byName(name);
    const waId = l.phone!.replace(/\D/g, "");
    const c = db.conversation.upsertByWaId({ waId, phone: waId, name });
    db.conversation.linkLead(c.id, l.id);
    for (const [body, direction, minsAgo] of msgs) {
      db.message.create({ conversationId: c.id, direction, body, status: direction === "outbound" ? "read" : "received",
        sentBy: direction === "outbound" ? l.assignedTo : null, createdAt: new Date(Date.now() - minsAgo * 60e3).toISOString(), quiet: direction === "outbound" });
    }
  }

  // ── Invoicing: quotes, invoices and payments ──────────────────────────────
  const panel = (kw: number) => ({ description: `Mono PERC 545 Wp solar panels (${Math.round((kw * 1000) / 545)} nos)`, hsn: "85414300", qty: Math.round((kw * 1000) / 545), unit: "nos", rate: paise(14500), gstRate: 12 });
  const inverter = (kw: number) => ({ description: `${kw} kW on-grid string inverter`, hsn: "85044090", qty: 1, unit: "nos", rate: paise(kw * 4200), gstRate: 12 });
  const install = (kw: number) => ({ description: "Mounting structure, cabling, earthing and installation", hsn: "995461", qty: kw, unit: "kW", rate: paise(9500), gstRate: 18 });
  const system = (kw: number) => [panel(kw), inverter(kw), install(kw)];
  const docs: { type: "invoice" | "quote"; lead: string; kw: number; n: number; status?: "sent" | "accepted" | "rejected"; paid?: number[] }[] = [
    { type: "invoice", lead: "Kiran Pawar", kw: 16, n: 38, paid: [0.5, 1] },
    { type: "invoice", lead: "Suresh Jadhav", kw: 32, n: 27, paid: [0.6, 0.25] },
    { type: "invoice", lead: "Deepa Iyer", kw: 4, n: 19, paid: [1] },
    { type: "quote", lead: "Harish Nair", kw: 40, n: 9, status: "sent" },
    { type: "quote", lead: "Rahul Gupta", kw: 21, n: 13, status: "sent" },
    { type: "quote", lead: "Pooja Kulkarni", kw: 3, n: 4, status: "accepted" },
    { type: "quote", lead: "Vikram Rao", kw: 28, n: 1 },
    { type: "invoice", lead: "Pooja Kulkarni", kw: 1, n: 2, paid: [1] },
  ];
  for (const doc of docs) {
    const l = byName(doc.lead);
    const issueDate = day(-doc.n);
    const created = inv.createInvoice({
      type: doc.type, leadId: l.id, customerName: l.company || l.name, customerPhone: l.phone, customerEmail: l.email,
      customerAddress: "Pune, Maharashtra", placeOfSupply: "Maharashtra", issueDate,
      dueDate: day(-doc.n + (doc.type === "quote" ? 30 : 15)), items: system(doc.kw),
      notes: doc.lead === "Pooja Kulkarni" && doc.type === "invoice" ? "Advance against the 3 kW system" : null,
    }, rohit.id, { status: doc.type === "invoice" ? "sent" : doc.status ?? "draft" });
    let left = created.total;
    (doc.paid ?? []).forEach((share, i) => {
      const amount = share === 1 ? left : Math.round(created.total * share);
      // the last instalment lands in the last few days, so "collected this month" isn't empty
      const paidOn = i === doc.paid!.length - 1 && doc.n > 20 && i > 0 ? day(-(2 + i)) : day(Math.min(0, -doc.n + 5 + i * 7));
      inv.addPayment(created.id, { amount, paidOn, method: i % 2 ? "upi" : "bank", reference: `UTR${200000 + i * 731 + doc.n}` });
      left -= amount;
    });
  }

  // ── Projects: installations in progress ───────────────────────────────────
  const projects: [string, string, string, number, number, [string, string, string, number][]][] = [
    ["Jadhav Hospital – 32 kW rooftop", "Suresh Jadhav", "active", -25, 10, [
      ["Structural survey and drawings", "done", imran.id, -20], ["Net-metering application with MSEDCL", "doing", sneha.id, 3],
      ["Mount structure and panels", "doing", imran.id, 5], ["Inverter commissioning", "todo", imran.id, 9], ["Handover and training", "todo", me.id, 12]]],
    ["Iyer Residence – 4 kW", "Deepa Iyer", "completed", -18, -2, [
      ["Site survey", "done", imran.id, -16], ["Installation", "done", imran.id, -8], ["Subsidy claim on PM Surya Ghar portal", "done", sneha.id, -3]]],
    ["Pawar Hotels – 16 kW", "Kiran Pawar", "active", -35, 4, [
      ["Panel installation", "done", imran.id, -12], ["Net meter installation by MSEDCL", "review", sneha.id, 1], ["Monitoring app setup", "todo", me.id, 4]]],
    ["Green Valley Society – proposal", "Harish Nair", "planning", -8, 20, [
      ["Shading analysis for 3 wings", "doing", imran.id, 2], ["Subsidy split per flat", "todo", me.id, 1]]],
  ];
  for (const [name, client, status, start, due, ptasks] of projects) {
    const p = pj.createProject({ name, clientName: byName(client).company || client, contactId: byName(client).contactId ?? null,
      status: status as "active", billingType: "fixed", startDate: day(start), dueDate: day(due), ownerId: rohit.id, members: [me.id, rohit.id, imran.id, sneha.id] }, rohit.id);
    ptasks.forEach(([title, stage, who, n], i) => {
      const t = pj.createTask({ projectId: p.id, title, stage, assigneeId: who, dueDate: day(n), priority: i === 1 ? "high" : "normal", position: i }, rohit.id);
      if (stage === "done") pj.addTime({ projectId: p.id, taskId: t.id, userId: who, minutes: 180 + i * 60, date: day(n), note: null });
      if (stage === "doing") pj.addTime({ projectId: p.id, taskId: t.id, userId: me.id, minutes: 45 + i * 30, date: day(-1 - i), note: "Review with client" });
    });
  }

  // ── Inventory: stock in two locations ─────────────────────────────────────
  const wh = invt.locations.list().length ? invt.locations.list()[0] : invt.locations.create({ name: "Main Warehouse, Hinjewadi", address: "Plot 18, Phase 2, Hinjewadi, Pune", branchId: null });
  const van = invt.locations.create({ name: "Site Van", address: null, branchId: null });
  const items: [string, string, string, string, number, number, number, number, number][] = [
    // name, sku, hsn, unit, sell ₹, cost ₹, gst, reorder, opening qty
    ["Mono PERC 545 Wp panel", "PNL-545", "85414300", "nos", 14500, 11800, 12, 40, 186],
    ["5 kW on-grid inverter", "INV-5K", "85044090", "nos", 42000, 33500, 12, 4, 9],
    ["10 kW on-grid inverter", "INV-10K", "85044090", "nos", 68000, 54800, 12, 3, 2],
    ["4 sq mm DC solar cable (100 m)", "CBL-4MM", "85444999", "roll", 6800, 5200, 18, 10, 24],
    ["MC4 connector pair", "MC4", "85366990", "pair", 180, 95, 18, 100, 420],
    ["GI mounting structure (per kW)", "STR-GI", "73089090", "kW", 5500, 4100, 18, 20, 64],
    ["Lightning arrester", "LA-01", "85354010", "nos", 3200, 2300, 18, 5, 3],
  ];
  const ids = items.map(([name, sku, hsn, unit, rate, cost, gst, reorder]) => invt.items.create({
    name, sku, hsn, unit, rate: paise(rate), costRate: paise(cost), gstRate: gst, reorderLevel: reorder, trackStock: true,
    description: null, category: name.includes("inverter") ? "Inverters" : name.includes("panel") ? "Panels" : "Balance of system", barcode: null, supplierId: null, tracking: "none",
  }).id);
  invt.recordMove({ kind: "opening", date: day(-45), locationId: wh.id, note: "Opening stock", lines: ids.map((id, i) => ({ itemId: id, qty: items[i][8], costRate: paise(items[i][5]) })) }, sneha.id);
  invt.recordMove({ kind: "transfer", date: day(-6), locationId: wh.id, toLocationId: van.id, note: "Jadhav Hospital site", lines: [{ itemId: ids[0], qty: 40 }, { itemId: ids[5], qty: 20 }, { itemId: ids[4], qty: 60 }] }, imran.id);
  invt.recordMove({ kind: "out", date: day(-3), locationId: van.id, note: "Installed at Jadhav Hospital", lines: [{ itemId: ids[0], qty: 32 }, { itemId: ids[4], qty: 48 }] }, imran.id);
  invt.recordMove({ kind: "out", date: day(-1), locationId: wh.id, note: "Pawar Hotels inverter swap", lines: [{ itemId: ids[2], qty: 1 }] }, imran.id);

  // ── HR: staff, attendance and leave ───────────────────────────────────────
  const staffRows: [string, string, string, number, "male" | "female", string | null][] = [
    ["Rohit Kulkarni", "Sales Head", "Sales", 65000, "male", rohit.id], ["Priya Deshmukh", "Sales Executive", "Sales", 32000, "female", priya.id],
    ["Imran Shaikh", "Site Engineer", "Projects", 42000, "male", imran.id], ["Sneha Patil", "Accounts Executive", "Accounts", 30000, "female", sneha.id],
    ["Ganesh More", "Installation Technician", "Projects", 22000, "male", null], ["Sunil Kamble", "Installation Technician", "Projects", 21000, "male", null],
  ];
  const emps = staffRows.map(([name, designation, department, gross, gender, userId], i) => hr.staff.create({
    name, designation, department, gender, userId, joinedOn: day(-400 + i * 45), phone: `+91 98${String(22000000 + i * 1371713).slice(0, 8)}`,
    payMode: "bank", salary: { basic: paise(gross * 0.5), hra: paise(gross * 0.2), allowances: [{ name: "Special allowance", amount: paise(gross * 0.3) }] },
  }));
  const s = hr.hrSettings();
  for (let n = 21; n >= 0; n--) {
    const date = day(-n);
    for (const [i, e] of emps.entries()) {
      if (hr.offKind(e, date, s)) continue;
      const late = (i + n) % 9 === 0, absent = n > 0 && (i * 7 + n) % 23 === 0;
      if (n === 0 && i === 5) continue; // one technician not in yet today
      hr.attendance.mark(e.id, date, absent ? { status: "absent" } : { status: "present", inTime: late ? "10:12" : "09:25", outTime: n === 0 ? null : "18:40" }, sneha.id);
    }
  }
  hr.leave.create({ employeeId: emps[1].id, typeId: "cl", fromDate: day(4), toDate: day(5), half: false, reason: "Cousin's wedding in Nashik", createdBy: priya.id });
  hr.leave.create({ employeeId: emps[4].id, typeId: "sl", fromDate: day(-9), toDate: day(-9), half: false, reason: "Fever", createdBy: sneha.id, status: "approved", decidedBy: sneha.id });

  // ── Accounts: a few expenses ──────────────────────────────────────────────
  const expense = (re: RegExp) => ac.accounts.list().find((a) => a.type === "expense" && re.test(a.name)) ?? ac.accounts.list().find((a) => a.type === "expense")!;
  const bank = ac.accounts.sys("bank");
  const bills: [string, string, RegExp, number, number, number][] = [
    ["Kalpataru Properties", "Office rent – October", /rent/i, 45000, 18, 58],
    ["Kalpataru Properties", "Office rent – November", /rent/i, 45000, 18, 28],
    ["Meta Platforms Ireland", "Facebook & Instagram ads", /advert|marketing/i, 31000, 18, 50],
    ["Google India", "Google Ads", /advert|marketing/i, 44000, 18, 44],
    ["Meta Platforms Ireland", "Facebook & Instagram ads", /advert|marketing/i, 38000, 18, 20],
    ["Google India", "Google Ads", /advert|marketing/i, 52000, 18, 14],
    ["Indian Oil – fuel", "Site van fuel", /fuel|travel|convey/i, 8600, 0, 6],
    ["Jio Business", "Internet and phones", /phone|internet|telephone/i, 4200, 18, 3],
  ];
  for (const [vendor, description, re, amount, gst, n] of bills) {
    ac.bills.create({ kind: "expense", vendorId: null, vendorName: vendor, vendorGstin: null, billNo: null, date: day(-n), dueDate: null, placeOfSupply: "Maharashtra",
      items: [{ description, accountId: expense(re).id, amount: paise(amount), gstRate: gst }], claimItc: gst > 0, tdsSection: null, tdsRate: 0,
      paidFromAccountId: bank.id, notes: null }, sneha.id);
  }
  ac.syncSales(true); // post the invoices and payments to the books now, not on first visit
}
