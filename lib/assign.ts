import db, { type FullLead } from "./db";

export type AssignMode = "off" | "round_robin" | "fixed";

export interface AssignConfig {
  mode: AssignMode;
  pool: string[];
  fixed: string;
  manualToCreator: boolean;
  bySource: Record<string, string>;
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
function nextRoundRobin(pool: string[]): string | null {
  const active = new Set(activeIds());
  let order = pool.filter((id) => active.has(id));
  if (!order.length) order = db.user.findAll().filter((u) => u.active).map((u) => u.id);
  if (!order.length) return null;
  const last = db.settings.get("assignstate.rr");
  const i = last ? order.indexOf(last) : -1;
  const pick = order[(i + 1) % order.length];
  db.settings.set("assignstate.rr", pick);
  return pick;
}

/** Decide who should own a new lead, or null to leave it unassigned. */
export function pickAssignee(source: string, createdBy?: string | null): string | null {
  const cfg = getAssignConfig();
  const active = new Set(activeIds());
  const fixedFor = cfg.bySource[source];
  if (fixedFor && active.has(fixedFor)) return fixedFor;
  if (source === "manual" && createdBy && cfg.manualToCreator) return createdBy;
  if (cfg.mode === "fixed") return active.has(cfg.fixed) ? cfg.fixed : null;
  if (cfg.mode === "round_robin") return nextRoundRobin(cfg.pool);
  return null;
}

/** Assign a freshly created lead according to the rules. Returns the updated lead. */
export function autoAssign(lead: FullLead, createdBy?: string | null): FullLead {
  if (lead.assignedTo) return lead;
  const to = pickAssignee(lead.source, createdBy);
  if (!to) return lead;
  const updated = db.lead.update(lead.id, { assignedTo: to });
  const name = db.user.findById(to)?.name ?? "teammate";
  db.leadNote.add(lead.id, null, `Assigned to ${name}${to === createdBy ? "" : " (automatic)"}`, "system");
  return updated;
}
