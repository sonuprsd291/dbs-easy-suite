import { baseInvRole } from "@/lib/inventory-roles";
/** DBS Easy Inventory: guards and shared bits for the API routes. */
import { NextRequest, NextResponse } from "next/server";
import db, { toPublicUser, type PublicUser } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { userHasApp } from "@/lib/apps";
import { enabledModules } from "@/lib/licence";
import { notify } from "@/lib/notifications";
import { emitInvEvent, type ItemWithStock, type LowHit } from "@/lib/inventory-db";
import { featureOn } from "@/lib/features";
import { listBranches } from "@/lib/branches";

export type InventoryRole = "manager" | "staff" | "viewer";

/** Admins are Managers; anyone else without a role is Store staff. */
export function inventoryRole(user: Pick<PublicUser, "role" | "appRoles">): InventoryRole {
  return baseInvRole(user.appRoles?.inventory, user.role === "admin");
}

/**
 * Signed in, Inventory switched on and given to this person.
 * `need`: "read" = anyone with the app · "record" = manager or store staff · "manage" = manager only.
 */
export function requireInventory(req: NextRequest, need: "read" | "record" | "manage"): { user: PublicUser; role: InventoryRole } | { error: NextResponse } {
  const auth = requireUser(req);
  if ("error" in auth) return auth;
  if (!enabledModules().includes("inventory")) return { error: NextResponse.json({ error: "Inventory is switched off" }, { status: 404 }) };
  if (!userHasApp(auth.user, "inventory")) return { error: NextResponse.json({ error: "You don't have access to Inventory" }, { status: 403 }) };
  const role = inventoryRole(auth.user);
  if (need === "record" && role === "viewer") return { error: NextResponse.json({ error: "You have view-only access to Inventory" }, { status: 403 }) };
  if (need === "manage" && role !== "manager") return { error: NextResponse.json({ error: role === "viewer" ? "You have view-only access to Inventory" : "Only an inventory manager can do that" }, { status: 403 }) };
  return { user: auth.user, role };
}

export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Store staff don't see costs or stock value. */
export const seesCost = (role: InventoryRole) => role !== "staff";
export function shapeItem(it: ItemWithStock, role: InventoryRole) {
  return seesCost(role) ? it : { ...it, costRate: 0, value: 0 };
}

export const lowAlertsOn = () => db.settings.get("inventory.lowAlerts") !== "0";

/** Tell inventory managers (and admins) when items fall to their reorder level. The person who did it is told too. */
export function alertLow(hits: LowHit[]) {
  if (!hits.length) return;
  for (const h of hits) emitInvEvent("low", h.id, `${h.name}: ${h.qty}${h.unit ? " " + h.unit : ""} left`);
  if (!lowAlertsOn()) return;
  const to = db.user.findAll().filter((u) => u.active).map(toPublicUser).filter((u) => userHasApp(u, "inventory") && inventoryRole(u) === "manager").map((u) => u.id);
  const one = hits[0];
  const title = hits.length === 1 ? `Low stock: ${one.name}` : `${hits.length} items are low on stock`;
  const body = hits.slice(0, 4).map((h) => `${h.name}: ${h.qty}${h.unit ? " " + h.unit : ""} left${h.level ? ` (reorder at ${h.level})` : ""}`).join(" · ");
  void notify(to, { kind: "stock", title, body, url: hits.length === 1 ? `/inventory/items/${one.id}` : "/inventory/items?low=1", group: "stock-low" });
}

export const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
export const todayIso = () => { const t = new Date(Date.now() + 330 * 60000); return t.toISOString().slice(0, 10); };

export function cleanLocation(b: Record<string, unknown>): { error: string } | { value: { name: string; address: string | null; branchId: string | null } } {
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 80) : "";
  if (!name) return { error: "Give the location a name" };
  const address = typeof b.address === "string" ? b.address.trim().slice(0, 300) || null : null;
  let branchId = typeof b.branchId === "string" && b.branchId ? b.branchId : null;
  if (branchId && !(featureOn("branches") && listBranches().some((x) => x.id === branchId))) branchId = null;
  return { value: { name, address, branchId } };
}

/** Store staff see what was ordered and what arrived, not the prices. */
export function shapePO<T extends { lines: { rate: number }[]; subtotal: number; tax: number; total: number; receivedValue: number; toBill: number }>(po: T, role: InventoryRole): T {
  return seesCost(role) ? po : { ...po, lines: po.lines.map((l) => ({ ...l, rate: 0 })), subtotal: 0, tax: 0, total: 0, receivedValue: 0, toBill: 0 };
}

/** Can this person turn received goods into a bill in Accounts? (Accounts on, and they're an accountant there) */
export function canBill(user: PublicUser): boolean {
  if (!enabledModules().includes("accounts") || !userHasApp(user, "accounts")) return false;
  return user.role === "admin" || user.appRoles?.accounts === "accountant";
}

/** Once a day or so: tell managers about batches that expire within the warning window (each batch once). */
export async function runExpiryAlerts() {
  const { tracking, expiryCutoff } = await import("@/lib/inventory-db");
  const due = tracking.expiring(expiryCutoff()).filter((b) => !b.alertedAt);
  if (!due.length) return;
  const to = db.user.findAll().filter((u) => u.active).map(toPublicUser).filter((u) => userHasApp(u, "inventory") && inventoryRole(u) === "manager").map((u) => u.id);
  const fmt = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  await notify(to, {
    kind: "stock", group: "stock-expiry", url: "/inventory#expiring",
    title: due.length === 1 ? `Expiring: ${due[0].itemName} batch ${due[0].batchNo}` : `${due.length} batches expiring soon`,
    body: due.slice(0, 4).map((b) => `${b.itemName} ${b.batchNo}: ${Math.round(b.qty * 1000) / 1000}${b.unit ? " " + b.unit : ""}, ${fmt(b.expiry)}`).join(" · "),
  });
  tracking.markAlerted(due.map((b) => b.id));
}

/** A PO above the approval limit: tell the admins */
export function askApproval(ref: string, id: string, total: number, by: string) {
  const admins = db.user.findAll().filter((u) => u.active && u.role === "admin").map((u) => u.id);
  void notify(admins, { kind: "stock", title: `Approve ${ref}?`, body: `${by} wants to order ₹${Math.round(total / 100).toLocaleString("en-IN")}`, url: `/inventory/purchases/${id}` });
}

/** Manufacturing screens: Inventory on and the Manufacturing feature switched on */
export function requireMaking(req: NextRequest, need: "read" | "record" | "manage") {
  const a = requireInventory(req, need);
  if ("error" in a) return a;
  if (!featureOn("manufacturing")) return { error: NextResponse.json({ error: "Manufacturing is switched off (Core settings → Features)" }, { status: 404 }) };
  return a;
}
