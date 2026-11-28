import db, { type FullLead } from "./db";
import { fieldDefs, matchAll, type Cond } from "./lead-fields";
import { branchSettings, routeBranch } from "./branches";

export type AssignMode = "off" | "round_robin" | "fixed";

export interface AssignConfig {
  mode: AssignMode;
  pool: string[];
  fixed: string;
  manualToCreator: boolean;
  bySource: Record<string, string>;
}

export interface AssignRule {
  id: string;
  name: string;
  conds: Cond[];
  /** user = one person · share = take turns · none = leave unassigned */
  action: "user" | "share" | "none";
  users: string[];
}

export function getRules(): AssignRule[] {
  try {
    const arr = JSON.parse(db.settings.get("assign.rules") || "[]");
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((r) => r && typeof r === "object" && r.id)
      .map((r) => ({
        id: String(r.id), name: String(r.name ?? ""),
        conds: Array.isArray(r.conds) ? r.conds.filter((c: Cond) => c && c.field && c.op) : [],
        action: ["user", "share", "none"].includes(r.action) ? r.action : "user",
        users: Array.isArray(r.users) ? r.users.map(String) : [],
      }));
  } catch { return []; }
}

export const ASSIGN_SOURCES = ["meta", "google", "whatsapp", "form", "manual"] as const;

export function getAssignConfig(): AssignConfig {
  const all = db.settings.getAll();
  const mode = (["round_robin", "fixed"].includes(all["assign.mode"]) ? all["assign.mode"] : "off") as AssignMode;
  return {
    mode,
    pool: (all["assign.pool"] ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    fixed: all["assign.fixed"] ?? "",
    manualToCreator: all["assign.manualToCreator"] !== "0",
    bySource: Object.fromEntries(ASSIGN_SOURCES.map((s) => [s, all[`assign.source.${s}`] ?? ""]).filter(([, v]) => v)),
  };
}

function activeIds(): string[] {
  return db.user.findAll().filter((u) => u.active).map((u) => u.id);
}

/** Next teammate in the rotation (only active people; empty pool = everyone). */
export function nextRoundRobin(pool: string[], key = "assignstate.rr"): string | null {
  const active = new Set(activeIds());
  let order = pool.filter((id) => active.has(id));
  if (!order.length) order = db.user.findAll().filter((u) => u.active).map((u) => u.id);
  if (!order.length) return null;
  const last = db.settings.get(key);
  const i = last ? order.indexOf(last) : -1;
  const pick = order[(i + 1) % order.length];
  db.settings.set(key, pick);
  return pick;
}

/** Decide who should own a new lead, or null to leave it unassigned. */
export function pickAssignee(lead: FullLead, createdBy?: string | null): string | null {
  const source = lead.source;
  const cfg = getAssignConfig();
  const active = new Set(activeIds());
  // 1) Custom rules, first match wins
  const rules = getRules();
  if (rules.length) {
    const defs = fieldDefs(db.customField.findAll());
    for (const r of rules) {
      if (!matchAll(lead as unknown as Record<string, unknown>, r.conds, defs)) continue;
      if (r.action === "none") return null;
      if (r.action === "user") { const u = r.users.find((id) => active.has(id)); if (u) return u; continue; }
      const pick = nextRoundRobin(r.users, `assignstate.rule.${r.id}`);
      if (pick) return pick;
    }
  }
  const fixedFor = cfg.bySource[source];
  if (fixedFor && active.has(fixedFor)) return fixedFor;
  if (source === "manual" && createdBy && cfg.manualToCreator) return createdBy;
  if (cfg.mode === "fixed") return active.has(cfg.fixed) ? cfg.fixed : null;
  if (cfg.mode === "round_robin") return nextRoundRobin(cfg.pool);
  return null;
}

/** Assign a freshly created lead according to the rules. Returns the updated lead. */
export function autoAssign(lead: FullLead, createdBy?: string | null, why?: string): FullLead {
  // Branches first: a known PIN puts the lead in its branch, and that branch's team takes it
  lead = routeBranch(lead, { by: createdBy ?? null });
  if (lead.branchId && branchSettings().owner === "branch") return lead; // the whole branch has it
  if (lead.assignedTo) return lead;
  const to = pickAssignee(lead, createdBy);
  if (!to) return lead;
  const updated = db.lead.update(lead.id, { assignedTo: to });
  const name = db.user.findById(to)?.name ?? "teammate";
  db.leadNote.add(lead.id, null, `Assigned to ${name}${to === createdBy ? "" : " (automatic)"}`, "system");
  return updated;
}
