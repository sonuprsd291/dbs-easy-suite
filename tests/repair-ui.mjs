// Repair Service pack: browser walkthrough (admin, technician, customer link, phone width).
//   BASE=http://localhost:3000 node tests/repair-ui.mjs <screenshot dir>
// Run tests/repair-e2e.mjs first on the same database: this uses the team, branch and lead it makes.
import { createRequire } from "node:module"; const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE || "http://localhost:3000";
const OUT = process.argv[2] || ".";
const browser = await chromium.launch();
let n = 0, fail = 0;
const check = (name, cond, extra) => { n++; if (cond) console.log(`ok ${n} - ${name}`); else { fail++; console.log(`NOT OK ${n} - ${name}`, extra ?? ""); } };

async function session(email, password, viewport = { width: 1366, height: 860 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|401|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const r = await page.request.post(`${BASE}/api/auth/login`, { data: { email, password } });
  if (!r.ok()) throw new Error(`login ${email} ${r.status()}`);
  return { ctx, page, errors };
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });

// ── Admin
const A = await session("admin@example.com", "AdminPass#2026");
const api = A.page.request;
const dup = await (await api.post(`${BASE}/api/leads/check`, { data: { phone: "+91 98000 11111" } })).json();
const lead = dup.duplicates[0];
const techs = (await (await api.get(`${BASE}/api/repair/jobs`)).json()).technicians;
const tech = techs.find((t) => t.name === "Tara Tech");
const made = await (await api.post(`${BASE}/api/repair/jobs`, { data: { leadId: lead.id, deviceType: "Laptop", brand: "HP", model: "Pavilion 15", issue: "Keyboard not working", technicianId: tech.id, estimate: 1800 } })).json();

await A.page.goto(`${BASE}/crm/repair`); await A.page.waitForLoadState("networkidle");
check("jobs page lists the job", await A.page.getByText(made.code).first().isVisible());
check("sidebar shows Repair jobs", await A.page.getByRole("link", { name: /Repair jobs/ }).first().isVisible());
await shot(A.page, "01-jobs");
// Search
const search = A.page.getByPlaceholder(/search/i).first();
await search.fill("Pavilion"); await A.page.waitForTimeout(400);
check("search finds by model", await A.page.getByText(made.code).first().isVisible());
await search.fill("zzzz-nothing"); await A.page.waitForTimeout(400);
check("search hides non-matching", !(await A.page.getByText(made.code).first().isVisible().catch(() => false)));
await search.fill("");
// Book-in dialog opens
const book = A.page.getByRole("button", { name: /book in/i }).first();
check("Book in button", await book.isVisible());
await book.click(); await A.page.waitForTimeout(500);
await shot(A.page, "02-book-in");
check("book-in form shows problem field", await A.page.getByText(/problem/i).first().isVisible());
await A.page.keyboard.press("Escape");

// Job page
await A.page.goto(`${BASE}/crm/repair/${made.id}`); await A.page.waitForLoadState("networkidle");
check("job page shows code and device", await A.page.getByText(made.code).first().isVisible() && await A.page.getByText(/Pavilion 15/).first().isVisible());
check("job page shows branch", await A.page.getByText("Acme North").first().isVisible());
await shot(A.page, "03-job");
// Print job sheet
await A.page.goto(`${BASE}/crm/repair/${made.id}/print`); await A.page.waitForLoadState("networkidle");
check("job sheet shows code and terms", await A.page.getByText(made.code).first().isVisible() && await A.page.getByText(/backup|warranty/i).first().isVisible());
await shot(A.page, "04-job-sheet");

// Lead Devices tab + header badge
await A.page.goto(`${BASE}/crm/leads/${lead.id}`); await A.page.waitForLoadState("networkidle");
const tab = A.page.getByRole("tab", { name: /Devices/ }).or(A.page.getByRole("button", { name: /Devices/ })).first();
check("lead has Devices tab", await tab.isVisible());
await tab.click(); await A.page.waitForTimeout(600);
check("Devices tab lists the job", await A.page.getByText(made.code).first().isVisible());
await shot(A.page, "05-lead-devices");

// Home card
await A.page.goto(`${BASE}/`); await A.page.waitForLoadState("networkidle");
await shot(A.page, "06-home");
check("home shows repair card", await A.page.getByText(/repair/i).first().isVisible());

// Settings card
await A.page.goto(`${BASE}/crm/settings`); await A.page.waitForLoadState("networkidle");
const rs = A.page.getByText("Repair jobs").first();
check("CRM settings has Repair jobs", await rs.isVisible().catch(() => false));
await rs.click().catch(() => {}); await A.page.waitForTimeout(800);
await shot(A.page, "07-settings");
check("admin pages had no JS errors", A.errors.length === 0, A.errors.slice(0, 5).join(" | "));

// Mobile jobs page
const M = await session("admin@example.com", "AdminPass#2026", { width: 390, height: 844 });
await M.page.goto(`${BASE}/crm/repair`); await M.page.waitForLoadState("networkidle");
const sw = await M.page.evaluate(() => document.documentElement.scrollWidth);
check("mobile: no sideways scroll", sw <= 392, `scrollWidth ${sw}`);
await shot(M.page, "08-mobile-jobs");
await M.page.goto(`${BASE}/crm/repair/${made.id}`); await M.page.waitForLoadState("networkidle");
const sw2 = await M.page.evaluate(() => document.documentElement.scrollWidth);
check("mobile job page: no sideways scroll", sw2 <= 392, `scrollWidth ${sw2}`);
await shot(M.page, "09-mobile-job");

// ── Technician
const T = await session("tech@example.com", "TeamPass#2026");
await T.page.goto(`${BASE}/`); await T.page.waitForLoadState("networkidle");
check("technician lands on repair jobs", T.page.url().includes("/crm/repair"), T.page.url());
check("technician sees own job", await T.page.getByText(made.code).first().isVisible());
check("technician has no Book in", !(await T.page.getByRole("button", { name: /book in/i }).first().isVisible().catch(() => false)));
await shot(T.page, "10-tech-jobs");
await T.page.goto(`${BASE}/crm/repair/${made.id}`); await T.page.waitForLoadState("networkidle");
await shot(T.page, "11-tech-job");
check("technician pages had no JS errors", T.errors.length === 0, T.errors.slice(0, 5).join(" | "));

// ── Customer page
const view = await (await api.get(`${BASE}/api/repair/jobs/${made.id}`)).json();
const C = await browser.newContext({ viewport: { width: 390, height: 844 } }); const cp = await C.newPage();
const cerr = []; cp.on("pageerror", (e) => cerr.push(e.message));
await cp.goto(`${BASE}/r/${view.job.publicToken}`); await cp.waitForLoadState("networkidle");
check("customer page shows job and status", await cp.getByText(made.code).first().isVisible());
await shot(cp, "12-customer");
check("customer page no JS errors", cerr.length === 0, cerr.join(" | "));

console.log(`\n${n - fail}/${n} passed`);
await browser.close();
process.exit(fail ? 1 : 0);
