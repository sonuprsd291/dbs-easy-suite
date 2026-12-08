/**
 * Branches (outlets): leads are routed to a branch by their PIN code, the branch's team takes turns to own them,
 * and Branch managers see every lead in their branches. With no branches set up nothing changes.
 */
import { featureOn } from "@/lib/features";
import { appUrl } from "@/lib/app-url";
import { enabledModules } from "@/lib/licence";
import { createId } from "@paralleldrive/cuid2";
import db, { getDb, type FullLead } from "@/lib/db";
import { notify } from "@/lib/notifications";
import { isMailConfigured, sendMail, escapeHtml } from "@/lib/mailer";
import { getEmailPrefs } from "@/lib/notify";

/** What prints on this branch's receipts and invoices (empty = the business's own details) */
export type BranchDetails = {
  displayName?: string; address?: string; phone?: string; email?: string; gstin?: string;
  bankName?: string; accountNo?: string; ifsc?: string; bankBranch?: string; upi?: string;
  upiQr?: string; stamp?: string; terms?: string; reviewUrl?: string;
  /** A line under the name ("Phone & appliance repairs"), the website, and a closing line at the bottom (e.g. cities served) */
  tagline?: string; website?: string; footer?: string;
};
export const DETAIL_KEYS = ["displayName", "tagline", "address", "phone", "email", "website", "gstin", "bankName", "accountNo", "ifsc", "bankBranch", "upi", "upiQr", "stamp", "terms", "reviewUrl", "footer"] as const;

export type Branch = {
  id: string; name: string; pins: string[]; members: string[];
  supportName: string | null; supportPhone: string | null; position: number;
  /** Only for leads where this field has this value (e.g. device = Printer); such a branch wins over a general one */
  onlyField: string | null; onlyValue: string | null;
  details: BranchDetails;
};
/** owner "turns": the branch's team take turns to own new leads; "branch": nobody owns them, the whole branch team gets them (branch managers see them) */
export type BranchSettings = { stageId: string | null; task: boolean; email: boolean; reassign: boolean; owner: "turns" | "branch"; defaultId: string | null };

let ready = false;
function d() {
  const g = getDb();
  if (!ready) {
    g.exec(`CREATE TABLE IF NOT EXISTS Branch (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, pins TEXT NOT NULL DEFAULT '[]', members TEXT NOT NULL DEFAULT '[]',
      supportName TEXT, supportPhone TEXT, position INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL)`);
    g.exec("CREATE INDEX IF NOT EXISTS idx_lead_branch ON Lead(branchId)");
    const cols = (g.prepare("PRAGMA table_info(Branch)").all() as { name: string }[]).map((c) => c.name);
    for (const c of ["onlyField", "onlyValue", "details"]) if (!cols.includes(c)) g.exec(`ALTER TABLE Branch ADD COLUMN ${c} TEXT`);
    ready = true;
  }
  return g;
}

let cache: Branch[] | null = null;
const obj = (s: string | null): BranchDetails => { try { const v = JSON.parse(s || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
const arr = (s: string) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };

export function listBranches(): Branch[] {
  // Branches is an optional feature: switched off, the rest of the app sees none
  if (!featureOn("branches")) return [];
  if (cache) return cache;
  const rows = d().prepare("SELECT * FROM Branch ORDER BY position, name").all() as (Omit<Branch, "pins" | "members" | "details"> & { pins: string; members: string; details: string | null })[];
  cache = rows.map((r) => ({ ...r, pins: arr(r.pins), members: arr(r.members), details: obj(r.details) }));
  return cache;
}
export const getBranch = (id: string | null | undefined) => (id ? listBranches().find((b) => b.id === id) ?? null : null);

/**
 * "110, 1220 201301 400001-400104" → ["110", "1220", "201301", "400001-400104"]:
 * the start of a PIN (110 = every PIN starting 110), a full PIN, or a range of full PINs.
 */
export function cleanPins(v: unknown): string[] {
  const raw = Array.isArray(v) ? v.join(",") : typeof v === "string" ? v : "";
  const out = raw.split(/[\s,;]+/).flatMap((p) => {
    const r = p.match(/^(\d{6})\s*[-–]\s*(\d{6})$/);
    if (r) { const [a, b] = [r[1], r[2]].sort(); return [`${a}-${b}`]; }
    const d = p.replace(/\D/g, "");
    return d.length >= 1 && d.length <= 6 ? [d] : [];
  });
  return [...new Set(out)].slice(0, 1000);
}

/** How closely a PIN rule fits (bigger = more specific), or 0 when it doesn't */
function pinScore(rule: string, pin: string): number {
  const r = rule.match(/^(\d{6})-(\d{6})$/);
  if (r) { const n = Number(pin); return pin.length === 6 && n >= Number(r[1]) && n <= Number(r[2]) ? 6 - Math.log10(Number(r[2]) - Number(r[1]) + 1) : 0; }
  return pin.startsWith(rule) ? rule.length : 0;
}

/** A lead's value for a field (a lead column or a custom field), for "only for" branches */
export function leadValue(lead: Record<string, unknown> | null | undefined, field: string): string {
  if (!lead || !field) return "";
  // A custom field first (it's what "only for" branches are usually about), then a lead column
  try { const c = typeof lead.custom === "string" ? JSON.parse(lead.custom) : lead.custom; const v = c?.[field]; if (v != null && v !== "") return String(v); } catch { /* no custom values */ }
  return typeof lead[field] === "string" ? String(lead[field]) : "";
}

export function saveBranch(input: { id?: string; name: string; pins: string[]; members: string[]; supportName?: string | null; supportPhone?: string | null; onlyField?: string | null; onlyValue?: string | null; details?: BranchDetails }): Branch {
  const g = d(), now = new Date().toISOString();
  const active = new Set(db.user.findAll().filter((u) => u.active).map((u) => u.id));
  const members = [...new Set(input.members.filter((m) => active.has(m)))];
  if (input.id && getBranch(input.id)) {
    g.prepare("UPDATE Branch SET name = ?, pins = ?, members = ?, supportName = ?, supportPhone = ?, onlyField = ?, onlyValue = ?, details = ?, updatedAt = ? WHERE id = ?")
      .run(input.name, JSON.stringify(input.pins), JSON.stringify(members), input.supportName ?? null, input.supportPhone ?? null, input.onlyField || null, input.onlyValue || null, JSON.stringify(input.details ?? {}), now, input.id);
  } else {
    const pos = ((g.prepare("SELECT MAX(position) AS p FROM Branch").get() as { p: number | null }).p ?? -1) + 1;
    input.id = createId();
    g.prepare("INSERT INTO Branch (id, name, pins, members, supportName, supportPhone, onlyField, onlyValue, details, position, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(input.id, input.name, JSON.stringify(input.pins), JSON.stringify(members), input.supportName ?? null, input.supportPhone ?? null, input.onlyField || null, input.onlyValue || null, JSON.stringify(input.details ?? {}), pos, now, now);
  }
  cache = null;
  return getBranch(input.id)!;
}

export function deleteBranch(id: string) {
  const g = d();
  g.transaction(() => { g.prepare("UPDATE Lead SET branchId = NULL WHERE branchId = ?").run(id); g.prepare("DELETE FROM Branch WHERE id = ?").run(id); })();
  cache = null;
}

export function branchSettings(): BranchSettings {
  const s = db.settings.getAll();
  return { stageId: s["branchcfg.stage"] || null, task: s["branchcfg.task"] !== "0", email: s["branchcfg.email"] !== "0", reassign: s["branchcfg.reassign"] !== "0", owner: s["branchcfg.owner"] === "branch" ? "branch" : "turns", defaultId: s["branchcfg.default"] || null };
}

/**
 * The branch that prints on a document when the lead has none: the one chosen as the main branch,
 * or the only branch when there is just one. null = the business details from Invoicing settings.
 */
export function defaultBranchId(): string | null {
  const all = listBranches();
  const id = branchSettings().defaultId;
  if (id && all.some((b) => b.id === id)) return id;
  return all.length === 1 ? all[0].id : null;
}
export function saveBranchSettings(v: Partial<BranchSettings>) {
  const out: Record<string, string> = {};
  if (v.stageId !== undefined) out["branchcfg.stage"] = v.stageId && db.stage.findById(v.stageId) ? v.stageId : "";
  for (const k of ["task", "email", "reassign"] as const) if (v[k] !== undefined) out[`branchcfg.${k}`] = v[k] ? "1" : "0";
  if (v.owner !== undefined) out["branchcfg.owner"] = v.owner === "branch" ? "branch" : "turns";
  if (v.defaultId !== undefined) out["branchcfg.default"] = v.defaultId && listBranches().some((b) => b.id === v.defaultId) ? v.defaultId : "";
  db.settings.setMany(out);
}

/**
 * The branch for a PIN code: the most specific rule wins (a full PIN beats a range, "1100" beats "110").
 * A branch that is only for some leads (device = Printer) wins over a general one when the lead fits, and is skipped when it doesn't.
 */
/** PIN-code routing is a lead assignment rule that comes with the Repair Service pack */
export const pinRoutingOn = () => (enabledModules() as string[]).includes("repair");

export function branchForPin(pin: string | null | undefined, lead?: Record<string, unknown> | null): Branch | null {
  if (!pinRoutingOn()) return null;
  const digits = String(pin ?? "").replace(/\D/g, "");
  if (digits.length < 3) return null;
  let best: Branch | null = null, top = 0;
  for (const b of listBranches()) {
    let bonus = 0;
    if (b.onlyField && b.onlyValue) {
      if (leadValue(lead, b.onlyField).trim().toLowerCase() !== b.onlyValue.trim().toLowerCase()) continue;
      bonus = 10;
    }
    for (const p of b.pins) { const sc = pinScore(p, digits); if (sc > 0 && sc + bonus > top) { best = b; top = sc + bonus; } }
  }
  return best;
}

/** Branch ids a person manages or works in. */
export const userBranchIds = (userId: string) => listBranches().filter((b) => b.members.includes(userId)).map((b) => b.id);

function nextInBranch(b: Branch): string | null {
  const active = new Set(db.user.findAll().filter((u) => u.active).map((u) => u.id));
  const order = b.members.filter((m) => active.has(m));
  if (!order.length) return null;
  const key = `assignstate.branch.${b.id}`;
  const last = db.settings.get(key);
  const pick = order[((last ? order.indexOf(last) : -1) + 1) % order.length];
  db.settings.set(key, pick);
  return pick;
}

/**
 * Put a lead in the right branch and, when it changes branch, give it to that branch's team.
 * - from a PIN (new lead, PIN typed or answered on WhatsApp), or a branch picked by hand (`branchId`)
 * - owner: next person in the branch (turns), unless the current owner already works there
 * Returns the lead as it is now.
 */
export function routeBranch(lead: FullLead, opts: { branchId?: string | null; by?: string | null; why?: string } = {}): FullLead {
  if (!listBranches().length) return lead;
  const target = opts.branchId !== undefined ? getBranch(opts.branchId) : branchForPin(lead.zip as string | null, lead as unknown as Record<string, unknown>);
  if (opts.branchId === undefined && !target) return lead; // unknown PIN: leave as it is
  if ((target?.id ?? null) === (lead.branchId ?? null) && (lead.assignedTo || !target)) return lead;

  let cur = lead;
  if ((target?.id ?? null) !== (lead.branchId ?? null)) {
    cur = db.lead.update(lead.id, { branchId: target?.id ?? null });
    const from = getBranch(lead.branchId)?.name;
    db.leadNote.add(lead.id, opts.by ?? null, target
      ? `${from ? `Branch changed from ${from} to` : "Branch set to"} ${target.name}${opts.branchId === undefined && lead.zip ? ` (PIN ${lead.zip})` : ""}`
      : `Removed from branch ${from}`, "system");
  }
  if (!target) return cur;

  const cfg = branchSettings();
  const ownerInBranch = !!cur.assignedTo && target.members.includes(cur.assignedTo);
  // Whole-branch mode: no single owner; everyone in the branch hears about it
  if (cfg.owner === "branch") {
    if (cur.branchId !== lead.branchId || opts.branchId === undefined) {
      if (cur.assignedTo && !ownerInBranch && cfg.reassign) cur = db.lead.update(cur.id, { assignedTo: null });
      const first = db.stage.first();
      if (cfg.stageId && first && cur.stageId === first.id) cur = db.lead.update(cur.id, { stageId: cfg.stageId });
      if (cur.branchId !== lead.branchId) void tellBranch(target, cur, null);
    }
    return cur;
  }
  if (!ownerInBranch && (!cur.assignedTo || cfg.reassign)) {
    const to = nextInBranch(target);
    if (to) {
      cur = db.lead.update(cur.id, { assignedTo: to });
      db.leadNote.add(cur.id, null, `Assigned to ${db.user.findById(to)?.name ?? "a teammate"} (${target.name} branch)`, "system");
      // "Assigned" stage, if chosen, for leads still in the first stage
      const first = db.stage.first();
      if (cfg.stageId && first && cur.stageId === first.id) cur = db.lead.update(cur.id, { stageId: cfg.stageId });
      if (cfg.task) db.task.create({ leadId: cur.id, title: `Call ${cur.name} (new ${target.name} lead)`, dueAt: new Date(Date.now() + 30 * 60000).toISOString(), assigneeId: to, createdBy: opts.by ?? null });
      void tellBranch(target, cur, to);
    }
  }
  return cur;
}

/** After PIN codes change: open leads with no branch yet that now match one go to it (and its team). Returns how many moved. */
export function routeUnbranched(by: string | null = null): number {
  if (!listBranches().length) return 0;
  const rows = db.query<{ id: string }>(
    "SELECT l.id FROM Lead l JOIN Stage s ON s.id = l.stageId WHERE (l.branchId IS NULL OR l.branchId = '') AND l.zip IS NOT NULL AND trim(l.zip) <> '' AND s.type IN ('open', 'qualified') LIMIT 2000");
  let moved = 0;
  for (const { id } of rows) {
    const lead = db.lead.findById(id);
    if (lead && routeBranch(lead, { by }).branchId) moved++;
  }
  return moved;
}

async function tellBranch(b: Branch, lead: FullLead, owner: string | null) {
  const ownerName = owner ? db.user.findById(owner)?.name ?? "a teammate" : `the ${b.name} team`;
  await notify(b.members, { kind: "assigned", title: `New lead for ${b.name}: ${lead.name}`, body: `Given to ${ownerName}${lead.phone ? ` · ${lead.phone}` : ""}`, url: `/crm/leads/${lead.id}` });
  if (!branchSettings().email || !isMailConfigured()) return;
  const base = appUrl();
  const to = b.members.map((id) => db.user.findById(id)).filter((u) => u?.active && u.email && getEmailPrefs(u.id).lead).map((u) => u!.email);
  if (!to.length) return;
  const lines = [`A new lead was routed to the ${b.name} branch and given to ${ownerName}.`, `${lead.name}${lead.phone ? ` · ${lead.phone}` : ""}${lead.zip ? ` · PIN ${lead.zip}` : ""}`];
  await sendMail({
    to, subject: `New ${b.name} lead: ${lead.name}`, text: lines.join("\n") + (base ? `\n\n${base}/crm/leads/${lead.id}` : ""),
    html: lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("") + (base ? `<p><a href="${escapeHtml(`${base}/crm/leads/${lead.id}`)}">Open the lead</a></p>` : ""),
  }).catch((e) => console.warn("[branches] email failed", e instanceof Error ? e.message : e));
}
