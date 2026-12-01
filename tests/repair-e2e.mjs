// Repair Service pack: end-to-end API checks against a running server.
//   BASE=http://localhost:3000 node tests/repair-e2e.mjs
// Needs a fresh database and every app unlocked (an issuer install, LICENCE_PRIVATE_KEY set),
// otherwise the pack can't be switched on.
const BASE = process.env.BASE || "http://localhost:3000";
const jar = () => { const c = new Map(); return {
  async f(path, init = {}) {
    const res = await fetch(BASE + path, { ...init, redirect: "manual", headers: { "content-type": "application/json", cookie: [...c].map(([k, v]) => `${k}=${v}`).join("; "), ...(init.headers || {}) } });
    for (const sc of res.headers.getSetCookie?.() ?? []) { const [kv] = sc.split(";"); const i = kv.indexOf("="); c.set(kv.slice(0, i), kv.slice(i + 1)); }
    return res;
  },
  async j(path, init) { const r = await this.f(path, init); let b = null; try { b = await r.json(); } catch {} return { s: r.status, b }; },
}; };
let n = 0, fail = 0;
const check = (name, cond, extra) => { n++; if (cond) console.log(`ok ${n} - ${name}`); else { fail++; console.log(`NOT OK ${n} - ${name}`, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ""); } };
const P = (b) => ({ method: "POST", body: JSON.stringify(b) });
const PATCH = (b) => ({ method: "PATCH", body: JSON.stringify(b) });

const admin = jar(), tech = jar(), sales = jar(), bm = jar(), anon = jar();
const creds = { email: "admin@example.com", password: "AdminPass#2026" };
const st = await anon.j("/api/auth/setup");
if (st.b?.needsSetup) await admin.j("/api/auth/setup", P({ name: "Admin", ...creds })); else await admin.j("/api/auth/login", P(creds));

// Pack off: nothing shows
await admin.j("/api/settings", P({ "modules.enabled": JSON.stringify(["crm", "invoice"]) }));
let r = await admin.j("/api/repair/jobs");
check("pack off: repair API refused", r.s === 403 || r.s === 404, r);
r = await admin.j("/api/branches");
check("pack off: no branches", r.s >= 400 || (r.b?.branches ?? []).length === 0, r);
r = await admin.j("/api/branches", P({ name: "Off Branch", pins: "999" }));
check("pack off: branch can't be saved (no 500)", r.s === 404, r);

// Pack on
await admin.j("/api/settings", P({ "modules.enabled": JSON.stringify(["crm", "invoice", "repair"]) }));
r = await admin.j("/api/repair/jobs");
check("pack on: jobs list works", r.s === 200 && Array.isArray(r.b.jobs), r);

// Team
const mkUser = async (name, email, appRoles) => {
  const x = await admin.j("/api/users", P({ name, email, password: "TeamPass#2026", role: "user", apps: ["crm", "invoice"], appRoles }));
  return x.b?.id ?? x.b?.user?.id;
};
const techId = await mkUser("Tara Tech", "tech@example.com", { crm: "technician" });
const salesId = await mkUser("Sam Sales", "sales@example.com", { crm: "sales" });
const bmId = await mkUser("Bina Branch", "bm@example.com", { crm: "branch" });
check("team created", techId && salesId && bmId, { techId, salesId, bmId });
for (const [j, e] of [[tech, "tech"], [sales, "sales"], [bm, "bm"]]) await j.j("/api/auth/login", P({ email: `${e}@example.com`, password: "TeamPass#2026" }));

// Branches + PIN routing
const north = await admin.j("/api/branches", P({ name: "Acme North", pins: "110, 400001-400100", members: [salesId, bmId], details: { displayName: "Acme Repairs North", reviewUrl: "https://example.com/review" } }));
check("branch saved", north.s === 200 && north.b.id, north);
const printers = await admin.j("/api/branches", P({ name: "Acme Printers", pins: "110", members: [salesId], onlyField: "device", onlyValue: "Printer" }));
check("conditional branch can share a PIN", printers.s === 200, printers);
const clash = await admin.j("/api/branches", P({ name: "Clash", pins: "110" }));
check("same PIN in two general branches refused", clash.s === 400, clash);
r = await admin.j("/api/branches?pin=110092"); check("PIN prefix routes", r.b?.branch?.name === "Acme North", r.b);
r = await admin.j("/api/branches?pin=400050"); check("PIN range routes", r.b?.branch?.name === "Acme North", r.b);
r = await admin.j("/api/branches?pin=560001"); check("unknown PIN: no branch", r.b?.branch === null, r.b);
r = await admin.j("/api/branches?pin=110092&field=device&value=Printer"); check("conditional branch wins when lead fits", r.b?.branch?.name === "Acme Printers", r.b);

const lead = (await admin.j("/api/leads", P({ name: "Aqua Customer", phone: "+91 98000 11111", zip: "110092" }))).b;
check("lead with PIN routed to branch", lead?.branchId === north.b.id, lead);
const leadFull = (await admin.j(`/api/leads/${lead.id}`)).b;
const owner = leadFull?.assignedTo ?? leadFull?.lead?.assignedTo;
check("routed lead owned by a branch member", [salesId, bmId].includes(owner), { owner });
const other = (await admin.j("/api/leads", P({ name: "Other Customer", phone: "+91 98000 22222", zip: "560001", assignedTo: null }))).b;
check("unknown-PIN lead stays without branch", !other.branchId, other);

// Booking in
r = await admin.j("/api/repair/jobs", P({ leadId: lead.id, deviceType: "Laptop", brand: "dell", model: "Latitude 5420", issue: "" }));
check("job without problem refused", r.s === 400, r);
r = await admin.j("/api/repair/jobs", P({ leadId: lead.id, deviceType: "Spaceship", issue: "x" }));
check("unknown device type refused", r.s === 400, r);
r = await admin.j("/api/repair/jobs", P({ leadId: lead.id, deviceType: "Laptop", brand: "dell", model: "Latitude 5420", issue: "No display", technicianId: techId, estimate: 2500, serviceType: "store" }));
const job = r.b;
check("job booked in", r.s === 201 && /^JOB-\d{4}$/.test(job.code), r);
check("brand normalised to list spelling", job.brand === "Dell", job.brand);
check("store job starts at Device received", job.status === "received", job.status);
check("job view shows branch", job.branch === "Acme North", job.branch);
r = await admin.j("/api/repair/jobs", P({ leadId: lead.id, deviceType: "Printer", issue: "Paper jam", serviceType: "pickup", slotDate: "2026-12-05", slot: "09:00–12:00" }));
const job2 = r.b;
check("pickup job starts at visit booked", job2.status === "visit", job2.status);
r = await admin.j("/api/repair/jobs", P({ leadId: lead.id, deviceType: "Laptop", issue: "x", technicianId: "nobody" }));
check("unknown technician refused", r.s === 400, r);

// Access
r = await tech.j("/api/repair/jobs?status=all");
check("technician sees only own jobs", r.s === 200 && r.b.jobs.length === 1 && r.b.jobs[0].id === job.id, r.b?.jobs?.map((x) => x.code));
r = await tech.j(`/api/repair/jobs/${job2.id}`); check("technician can't open others' job", r.s === 404, r);
r = await tech.j("/api/repair/jobs", P({ leadId: lead.id, issue: "x" })); check("technician can't book in", r.s === 403, r);
r = await tech.j(`/api/repair/jobs/${job.id}`, PATCH({ estimate: 1, diagnosis: "Bad panel", parts: [{ name: "Screen", qty: 1, rate: 4000 }], status: "repair" }));
check("technician updates work", r.s === 200 && r.b.diagnosis === "Bad panel" && r.b.parts.length === 1 && r.b.status === "repair", r.b);
check("technician can't change estimate", r.b.estimate === 2500, r.b?.estimate);
r = await tech.j(`/api/repair/jobs/${job.id}`, { method: "DELETE" }); check("technician can't delete", r.s === 403, r);
r = await tech.j("/api/repair/summary"); check("technician summary has no money", r.s === 200 && r.b.due === 0 && r.b.techLoad.length === 0, r.b);

const ownerJar = owner === salesId ? sales : bm, notOwner = owner === salesId ? bm : sales;
r = await sales.j("/api/repair/jobs?status=all");
const salesSees = r.b?.jobs?.length ?? 0;
check(`sales (${owner === salesId ? "owner" : "not owner"}) sees jobs only on own leads`, owner === salesId ? salesSees === 2 : salesSees === 0, { salesSees });
r = await bm.j("/api/repair/jobs?status=all");
check("branch manager sees branch's jobs", (r.b?.jobs?.length ?? 0) === 2, r.b?.jobs?.length);
r = await anon.j("/api/repair/jobs"); check("anon refused", r.s === 401, r.s);

// Settings: admin only
r = await sales.j("/api/repair/settings", P({ prefix: "HACK" })); check("non-admin can't change repair settings", r.s === 403 || r.s === 401, r.s);
r = await sales.j("/api/repair/settings"); check("non-admin settings read hides stage mapping", r.s === 200 && r.b.statuses.every((s) => !("stage" in s)), r.b?.statuses?.[0]);

// Pipeline follows repairs
r = await admin.j("/api/repair/settings", P({ setupPipeline: true }));
check("pipeline setup", r.s === 200 && r.b.ok, r.b);
const stages = (await admin.j("/api/stages")).b;
const stageList = Array.isArray(stages) ? stages : stages?.stages ?? [];
const sName = (id) => stageList.find((s) => s.id === id)?.name;
await admin.j(`/api/repair/jobs/${job2.id}`, PATCH({ status: "received" }));
let L = (await admin.j(`/api/leads/${lead.id}`)).b; L = L.lead ?? L;
check("lead follows least advanced job (Device received)", sName(L.stageId) === "Device received", sName(L.stageId));

// Delivery needs payment when required
await admin.j("/api/repair/settings", P({ requirePayment: true }));
r = await admin.j(`/api/repair/jobs/${job.id}`, PATCH({ status: "delivered" }));
check("delivery blocked until paid", r.s === 400, r);

await admin.j("/api/invoices/settings", { method: "PUT", body: JSON.stringify({ name: "Acme Repairs", address: "1 Main Road, Delhi", registered: false, state: "07" }) });
// Invoice from job → paid moves job to Payment received
const inv = await admin.j("/api/invoices", P({ type: "invoice", customerName: "Aqua Customer", leadId: lead.id, items: [{ description: "Screen", qty: 1, rate: 400000, gstRate: 18 }] }));
const invId = inv.b?.id ?? inv.b?.invoice?.id;
check("invoice created for job", inv.s < 300 && invId, inv);
r = await admin.j(`/api/repair/jobs/link?ids=${job.id}`, P({ invoiceId: invId }));
check("job linked to invoice", r.b?.linked?.includes(job.code), r.b);
await admin.j(`/api/repair/jobs/${job.id}`, PATCH({ status: "ready" }));
const full = (await admin.j(`/api/invoices/${invId}`)).b; const total = (full.invoice ?? full).total;
r = await admin.j(`/api/invoices/${invId}/payments`, P({ amount: total, method: "UPI" }));
check("payment recorded", r.s < 300, r);
await new Promise((res) => setTimeout(res, 800));
r = await admin.j(`/api/repair/jobs/${job.id}`);
check("paid invoice moves job to Payment received", r.b.job.status === "paid", r.b.job.status);
check("job shows invoice paid", r.b.job.invoice && r.b.job.invoice.paid >= r.b.job.invoice.total, r.b.job.invoice);
r = await admin.j(`/api/repair/jobs/${job.id}`, PATCH({ status: "delivered", warrantyDays: 90 }));
check("paid job can be delivered", r.s === 200 && r.b.status === "delivered" && r.b.deliveredAt, r.b);
r = await admin.j(`/api/repair/jobs/${job2.id}`, PATCH({ status: "cancelled" }));
L = (await admin.j(`/api/leads/${lead.id}`)).b; L = L.lead ?? L;
check("lead moves to Delivered / Won when all back", sName(L.stageId) === "Delivered / Won", sName(L.stageId));

// Customer page + docs
r = await admin.j(`/api/repair/jobs/${job.id}`);
const page = await fetch(`${BASE}/r/${r.b.job.publicToken}`); const html = await page.text();
check("public job page loads without sign-in", page.status === 200 && html.includes(job.code), page.status);
const cpage = await fetch(`${BASE}/r/${r.b.customerToken}`); const chtml = await cpage.text();
check("customer page lists all items", cpage.status === 200 && chtml.includes(job.code) && chtml.includes(job2.code), cpage.status);
check("bad token shows invalid-link page", (await (await fetch(`${BASE}/r/xxxxxxxxxxxxxxxxxxxxxxxx`)).text()).includes("valid any more"));
r = await admin.f(`/api/repair/jobs/${job.id}/docs?pdf=receipt`);
check("receipt PDF renders", r.status === 200 && (r.headers.get("content-type") || "").includes("pdf"), r.status);

// Activity
const notes = await admin.j(`/api/leads/${lead.id}/comments`);
const txt = JSON.stringify(notes.b ?? "");
check("activity logs booking and status changes", txt.includes("booked in") && txt.includes("→"), notes.s);

// Statuses: custom step, required stay on
const cfg = (await admin.j("/api/repair/settings")).b;
const list = cfg.statuses.map((s) => s.id === "received" || s.id === "delivered" ? { ...s, on: false } : s);
list.splice(3, 0, { id: "c_qcheck", label: "Quality check", color: "#123456", on: true });
r = await admin.j("/api/repair/settings", P({ statuses: list }));
const cfg2 = (await admin.j("/api/repair/settings")).b;
check("custom status added", cfg2.statuses.some((s) => s.id === "c_qcheck" && s.kind === "working"), cfg2.statuses.map((s) => s.id));
check("required statuses stay on", cfg2.statuses.filter((s) => ["received", "delivered", "cancelled"].includes(s.id)).every((s) => s.on));

// ── Fixes: money, status and data safety
const salesMe = (await sales.j("/api/auth/me")).b; const sid = salesMe.user?.id ?? salesMe.id;
const cA = (await admin.j("/api/leads", P({ name: "Acme A", phone: "+91 96000 00001", assignedTo: sid }))).b;
const cB = (await admin.j("/api/leads", P({ name: "Acme B", phone: "+91 96000 00002", assignedTo: sid }))).b;
const invB = (await admin.j("/api/invoices", P({ type: "invoice", customerName: "Acme B", leadId: cB.id, items: [{ description: "x", qty: 1, rate: 10000 }] }))).b;
const invBId = invB.id ?? invB.invoice?.id;
const totB = ((await admin.j(`/api/invoices/${invBId}`)).b.invoice ?? (await admin.j(`/api/invoices/${invBId}`)).b).total;
await admin.j(`/api/invoices/${invBId}/payments`, P({ amount: totB, method: "UPI" }));
const jA = (await sales.j("/api/repair/jobs", P({ leadId: cA.id, deviceType: "Laptop", issue: "x" }))).b;
r = await sales.j(`/api/repair/jobs/${jA.id}`, PATCH({ invoiceId: invBId, status: "delivered" }));
check("another customer's paid invoice can't be put on a job", r.s === 400, r);
r = await admin.j(`/api/repair/jobs/link?ids=${jA.id}`, P({ invoiceId: invBId }));
check("link refuses another customer's invoice", (r.b?.linked ?? []).length === 0, r.b);
const walkin = (await admin.j("/api/invoices", P({ type: "invoice", customerName: "Walk-in", items: [{ description: "x", qty: 1, rate: 100 }] }))).b;
r = await admin.j(`/api/repair/jobs/link?ids=${jA.id}`, P({ invoiceId: walkin.id ?? walkin.invoice?.id }));
check("link refuses an invoice with no customer", (r.b?.linked ?? []).length === 0, r.b);
r = await sales.j("/api/repair/jobs", P({ leadId: cA.id, deviceType: "Laptop", issue: "x", status: "delivered" }));
check("a new job can't start as delivered", r.s === 400, r);
r = await sales.j("/api/repair/jobs", P({ leadId: cA.id, deviceType: "Laptop", issue: "x", status: "received" }));
check("a new job can start as received", r.s === 201 && r.b.status === "received", r);
const jT = (await admin.j("/api/repair/jobs", P({ leadId: cA.id, deviceType: "Laptop", issue: "x", technicianId: techId, parts: [{ name: "Screen", qty: 1, rate: 4000 }] }))).b;
r = await tech.j(`/api/repair/jobs/${jT.id}`, PATCH({ parts: [{ id: jT.parts[0].id, name: "Screen", qty: 2, rate: 0 }, { name: "Cable", qty: 1, rate: 150 }] }));
check("technician can't change a price, can add a part", r.s === 200 && r.b.parts[0].rate === 4000 && r.b.parts[0].qty === 2 && r.b.parts[1].rate === 150, r.b?.parts);
r = await tech.j(`/api/repair/jobs/${jT.id}`, PATCH({ status: "paid" })); check("technician can't mark Payment received", r.s === 400, r);
r = await tech.j(`/api/repair/jobs/${jT.id}`, PATCH({ status: "cancelled" })); check("technician can't return unrepaired", r.s === 400, r);
r = await admin.j(`/api/repair/jobs/${jT.id}`, PATCH({ status: "diagnosing" })); check("switched-off status refused", r.s === 400, r);
r = await tech.j(`/api/repair/jobs/${jT.id}`, PATCH({ photoId: "someone-elses-file" })); check("file ids can't be set by hand", r.b?.photoId === null, r.b?.photoId);
const d1 = (await admin.j("/api/leads", P({ name: "Dup One", phone: "+91 96000 00003" }))).b;
const d2 = (await admin.j("/api/leads", P({ name: "Dup Two", phone: "+91 96000 00004" }))).b;
const jD = (await admin.j("/api/repair/jobs", P({ leadId: d1.id, deviceType: "Laptop", issue: "merge me" }))).b;
await admin.j(`/api/repair/jobs/${jD.id}`);
r = await admin.j(`/api/leads/${d1.id}/merge`, P({ intoId: d2.id }));
r = await admin.j(`/api/repair/jobs/${jD.id}`);
check("merging customers moves their jobs", r.b.job.leadId === d2.id && r.b.job.customer?.name === "Dup Two", r.b.job);
r = await admin.j(`/api/repair/jobs?leadId=${d2.id}`); check("kept customer's Devices tab has the job", r.b.jobs.length === 1);
check("customer link follows the merge", (await (await fetch(`${BASE}/r/${r.b.jobs[0] && (await admin.j(`/api/repair/jobs/${jD.id}`)).b.customerToken}`)).text()).includes(jD.code));

// Big workshop: filters, search and counts cover every job, not just the newest 500
for (let i = 0; i < 520; i += 20) await Promise.all(Array.from({ length: 20 }, (_, k) => admin.j("/api/repair/jobs", P({ leadId: cA.id, deviceType: "Laptop", issue: `Bulk ${i + k}` }))));
r = await admin.j("/api/repair/jobs?status=all");
check("list is capped at 500 with the real total", r.b.jobs.length === 500 && r.b.total > 500 && r.b.counts.all === r.b.total, { n: r.b.jobs.length, total: r.b.total });
r = await admin.j(`/api/repair/jobs?status=all&q=${encodeURIComponent(job.code)}`);
check("search finds an old job", r.b.jobs.some((x) => x.id === job.id), r.b.jobs.map((x) => x.code));
r = await admin.j("/api/repair/jobs?status=open&tech=none");
check("status + technician filters on the server", r.b.jobs.every((x) => !x.technicianId), r.b.total);

// Delete
r = await admin.j(`/api/repair/jobs/${job2.id}`, { method: "DELETE" }); check("manager deletes job", r.s === 200, r);

// Pack off again: hidden, data kept
await admin.j("/api/settings", P({ "modules.enabled": JSON.stringify(["crm", "invoice"]) }));
r = await admin.j("/api/branches?pin=110092"); check("pack off: PIN routing off", r.s >= 400 || r.b?.branch === null, r.b);
await admin.j("/api/settings", P({ "modules.enabled": JSON.stringify(["crm", "invoice", "repair"]) }));
r = await admin.j(`/api/repair/jobs?status=all&q=${job.code}`); check("pack back on: data kept", r.b?.jobs?.some((x) => x.id === job.id), r.b?.jobs?.length);

console.log(`\n${n - fail}/${n} passed`);
process.exit(fail ? 1 : 0);
