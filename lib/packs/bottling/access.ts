/** Private Label Plant pack: plant roles and what each may do. Admins are the Owner. */
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import type { PublicUser } from "@/lib/db";
import { enabledModules } from "@/lib/licence";
import { userHasApp } from "@/lib/apps";
import { istToday, plants, plantSettings } from "./db";

export type PlantRole = "owner" | "head" | "supervisor" | "qc" | "store" | "dispatch" | "sales" | "procurement" | "accounts" | "auditor";

export function plantRole(u: Pick<PublicUser, "role" | "appRoles">): PlantRole {
  if (u.role === "admin") return "owner";
  const r = u.appRoles?.inventory;
  if (r && ["head", "supervisor", "qc", "store", "dispatch", "sales", "procurement", "accounts", "auditor"].includes(r)) return r as PlantRole;
  return r === "manager" ? "head" : r === "viewer" ? "auditor" : "store";
}

const CAN: Record<string, PlantRole[]> = {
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

/** Plants this person works at ([] = all): Owner, Accounts and Auditor see every plant */
export function plantsOf(u: PublicUser, role = plantRole(u)): string[] {
  if (role === "owner" || role === "accounts" || role === "auditor") return [];
  return plants.forUser(u.id);
}
export const inPlant = (scope: string[], locationId: string) => !scope.length || scope.includes(locationId);

/** Entries dated more than N days back need the Plant Head (stops quiet changes to old stock) */
export function backdateError(role: PlantRole, date: string): string | null {
  if (role === "owner" || role === "head") return null;
  const days = plantSettings().backdateDays;
  const limit = new Date(Date.parse(istToday()) - days * 864e5).toISOString().slice(0, 10);
  return date < limit ? `Entries more than ${days} days back need the Plant Head` : null;
}

export type Plant = { user: PublicUser; role: PlantRole; scope: string[] };
/** Signed in, the pack on, Inventory given to this person; `need` = a CAN key the role must have */
export function requirePlant(req: NextRequest, need?: keyof typeof CAN, sees?: keyof typeof SEES): Plant | { error: NextResponse } {
  const auth = requireUser(req);
  if ("error" in auth) return auth;
  if (!enabledModules().includes("bottling")) return { error: NextResponse.json({ error: "The Private Label Plant pack is switched off" }, { status: 404 }) };
  if (!userHasApp(auth.user, "inventory")) return { error: NextResponse.json({ error: "You don't have access to Inventory" }, { status: 403 }) };
  const role = plantRole(auth.user);
  if (need && !can(role, need)) return { error: NextResponse.json({ error: "Your plant role can't do that" }, { status: 403 }) };
  if (sees && !SEES[sees].includes(role)) return { error: NextResponse.json({ error: "Your plant role doesn't open this" }, { status: 403 }) };
  return { user: auth.user, role, scope: plantsOf(auth.user, role) };
}
export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
export const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
export const int = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && Number.isInteger(n) && n >= 0 ? n : NaN; };
