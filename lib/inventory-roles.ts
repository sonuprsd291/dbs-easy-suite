/** Inventory roles, shared by server and browser. Plant roles (Private Label Plant pack) map onto the three base roles. */
export type BaseInvRole = "manager" | "staff" | "viewer";
export function baseInvRole(raw: string | undefined | null, admin = false): BaseInvRole {
  if (admin) return "manager";
  const r = raw ?? "staff";
  if (r === "manager" || r === "head" || r === "procurement") return "manager";
  if (r === "viewer" || r === "sales" || r === "accounts" || r === "auditor") return "viewer";
  return "staff";
}
