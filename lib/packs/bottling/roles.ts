/** Private Label Plant pack: plant roles and what each may do (no server imports, so the menu can use it too). Admins are the Owner. */
export type PlantRole = "owner" | "head" | "supervisor" | "qc" | "store" | "dispatch" | "sales" | "procurement" | "accounts" | "auditor";

export function plantRole(u: { role: string; appRoles?: { inventory?: string | null } | null }): PlantRole {
  if (u.role === "admin") return "owner";
  const r = u.appRoles?.inventory;
  if (r && ["head", "supervisor", "qc", "store", "dispatch", "sales", "procurement", "accounts", "auditor"].includes(r)) return r as PlantRole;
  return r === "manager" ? "head" : r === "viewer" ? "auditor" : "store";
}

export const CAN: Record<string, PlantRole[]> = {
  setup: ["owner", "head"],
  order: ["owner", "head", "sales"],
  grn: ["owner", "head", "store"],
  run: ["owner", "head", "supervisor"],
  approve: ["owner", "head"],
  qc: ["owner", "head", "qc"],
  dispatch: ["owner", "head", "dispatch"],
  invoice: ["owner", "head", "accounts"],
  purchase: ["owner", "head", "procurement"],
};
export const can = (role: PlantRole, what: keyof typeof CAN) => CAN[what].includes(role);
/** Floor roles don't see prices, MRP or values */
export const seesPrices = (role: PlantRole) => !["supervisor", "qc", "store", "dispatch"].includes(role);
/** Which modules a role sees at all (Store keepers don't open production; supervisors don't open dispatch…) */
export const SEES: Record<string, PlantRole[]> = {
  orders: ["owner", "head", "supervisor", "procurement", "sales", "dispatch", "accounts", "auditor"],
  runs: ["owner", "head", "supervisor", "qc", "sales", "accounts", "auditor"],
  dispatch: ["owner", "head", "store", "sales", "dispatch", "accounts", "auditor"],
  grn: ["owner", "head", "store", "procurement", "accounts", "auditor"],
};
