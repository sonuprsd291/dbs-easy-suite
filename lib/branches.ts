/**
 * Branches (outlets): leads are routed to a branch by their PIN code, the branch's team takes turns to own them,
 * and Branch managers see every lead in their branches. With no branches set up nothing changes.
 */
import { createId } from "@paralleldrive/cuid2";
import db, { getDb, type FullLead } from "@/lib/db";
import { notify } from "@/lib/notifications";
import { isMailConfigured, sendMail, escapeHtml } from "@/lib/mailer";
import { getEmailPrefs } from "@/lib/notify";

export type Branch = {
  id: string; name: string; pins: string[]; members: string[];
  supportName: string | null; supportPhone: string | null; position: number;
};
/** owner "turns": the branch's team take turns to own new leads; "branch": nobody owns them, the whole branch team gets them (branch managers see them) */
export type BranchSettings = { stageId: string | null; task: boolean; email: boolean; reassign: boolean; owner: "turns" | "branch" };

let ready = false;
function d() {
  const g = getDb();
  if (!ready) {
    g.exec(`CREATE TABLE IF NOT EXISTS Branch (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, pins TEXT NOT NULL DEFAULT '[]', members TEXT NOT NULL DEFAULT '[]',
      supportName TEXT, supportPhone TEXT, position INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL)`);
    g.exec("CREATE INDEX IF NOT EXISTS idx_lead_branch ON Lead(branchId)");
    ready = true;
  }
  return g;
}

let cache: Branch[] | null = null;
const arr = (s: string) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };

export function listBranches(): Branch[] {
  if (cache) return cache;
  const rows = d().prepare("SELECT * FROM Branch ORDER BY position, name").all() as (Omit<Branch, "pins" | "members"> & { pins: string; members: string })[];
  cache = rows.map((r) => ({ ...r, pins: arr(r.pins), members: arr(r.members) }));
  return cache;
}
export const getBranch = (id: string | null | undefined) => (id ? listBranches().find((b) => b.id === id) ?? null : null);

/** "110, 1220 201301" → ["110", "1220", "201301"]: digit prefixes of a 6-digit PIN */
export function cleanPins(v: unknown): string[] {
  const raw = Array.isArray(v) ? v.join(",") : typeof v === "string" ? v : "";
  return [...new Set(raw.split(/[\s,;]+/).map((p) => p.replace(/\D/g, "")).filter((p) => p.length >= 1 && p.length <= 6))].slice(0, 500);
}

export function saveBranch(input: { id?: string; name: string; pins: string[]; members: string[]; supportName?: string | null; supportPhone?: string | null }): Branch {
  const g = d(), now = new Date().toISOString();
  const active = new Set(db.user.findAll().filter((u) => u.active).map((u) => u.id));
  const members = [...new Set(input.members.filter((m) => active.has(m)))];
  if (input.id && getBranch(input.id)) {
    g.prepare("UPDATE Branch SET name = ?, pins = ?, members = ?, supportName = ?, supportPhone = ?, updatedAt = ? WHERE id = ?")
      .run(input.name, JSON.stringify(input.pins), JSON.stringify(members), input.supportName ?? null, input.supportPhone ?? null, now, input.id);
  } else {
    const pos = ((g.prepare("SELECT MAX(position) AS p FROM Branch").get() as { p: number | null }).p ?? -1) + 1;
    input.id = createId();
    g.prepare("INSERT INTO Branch (id, name, pins, members, supportName, supportPhone, position, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(input.id, input.name, JSON.stringify(input.pins), JSON.stringify(members), input.supportName ?? null, input.supportPhone ?? null, pos, now, now);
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
  return { stageId: s["branchcfg.stage"] || null, task: s["branchcfg.task"] !== "0", email: s["branchcfg.email"] !== "0", reassign: s["branchcfg.reassign"] !== "0", owner: s["branchcfg.owner"] === "branch" ? "branch" : "turns" };
}
export function saveBranchSettings(v: Partial<BranchSettings>) {
  const out: Record<string, string> = {};
  if (v.stageId !== undefined) out["branchcfg.stage"] = v.stageId && db.stage.findById(v.stageId) ? v.stageId : "";
  for (const k of ["task", "email", "reassign"] as const) if (v[k] !== undefined) out[`branchcfg.${k}`] = v[k] ? "1" : "0";
  if (v.owner !== undefined) out["branchcfg.owner"] = v.owner === "branch" ? "branch" : "turns";
  db.settings.setMany(out);
}

/** The branch for a PIN code: the longest matching prefix wins (so "1100" beats "110"). */
export function branchForPin(pin: string | null | undefined): Branch | null {
  const digits = String(pin ?? "").replace(/\D/g, "");
  if (digits.length < 3) return null;
  let best: Branch | null = null, len = 0;
  for (const b of listBranches()) for (const p of b.pins) if (p.length > len && digits.startsWith(p)) { best = b; len = p.length; }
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
  const target = opts.branchId !== undefined ? getBranch(opts.branchId) : branchForPin(lead.zip as string | null);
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

async function tellBranch(b: Branch, lead: FullLead, owner: string | null) {
  const ownerName = owner ? db.user.findById(owner)?.name ?? "a teammate" : `the ${b.name} team`;
  await notify(b.members, { kind: "assigned", title: `New lead for ${b.name}: ${lead.name}`, body: `Given to ${ownerName}${lead.phone ? ` · ${lead.phone}` : ""}`, url: `/crm/leads/${lead.id}` });
  // No single owner: every branch member gets the WhatsApp alert
  if (!owner) void import("@/lib/team-alerts").then((m) => m.alertUsers(b.members, lead.id)).catch(() => {});
  if (!branchSettings().email || !isMailConfigured()) return;
  const base = (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
  const to = b.members.map((id) => db.user.findById(id)).filter((u) => u?.active && u.email && getEmailPrefs(u.id).lead).map((u) => u!.email);
  if (!to.length) return;
  const lines = [`A new lead was routed to the ${b.name} branch and given to ${ownerName}.`, `${lead.name}${lead.phone ? ` · ${lead.phone}` : ""}${lead.zip ? ` · PIN ${lead.zip}` : ""}`];
  await sendMail({
    to, subject: `New ${b.name} lead: ${lead.name}`, text: lines.join("\n") + (base ? `\n\n${base}/crm/leads/${lead.id}` : ""),
    html: lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("") + (base ? `<p><a href="${escapeHtml(`${base}/crm/leads/${lead.id}`)}">Open the lead</a></p>` : ""),
  }).catch((e) => console.warn("[branches] email failed", e instanceof Error ? e.message : e));
}
