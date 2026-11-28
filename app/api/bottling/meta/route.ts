import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { vendors } from "@/lib/accounts-db";
import { enabledModules } from "@/lib/licence";
import { brands, clientParties, materials, packs, plantSettings, plants, products } from "@/lib/packs/bottling/db";
import { SEES, can, requirePlant, seesPrices } from "@/lib/packs/bottling/access";

/** Everything the plant screens need: role, what it may do, masters and settings */
export async function GET(req: NextRequest) {
  await connection();
  const a = requirePlant(req);
  if ("error" in a) return a.error;
  const prices = seesPrices(a.role);
  const scope = a.scope;
  return NextResponse.json({
    role: a.role, prices, me: { id: a.user.id, name: a.user.name },
    can: { setup: can(a.role, "setup"), order: can(a.role, "order"), grn: can(a.role, "grn"), run: can(a.role, "run"), approve: can(a.role, "approve"), qc: can(a.role, "qc") && plantSettings().qc, dispatch: can(a.role, "dispatch"), invoice: can(a.role, "invoice") && enabledModules().includes("invoice"), purchase: can(a.role, "purchase") },
    sees: Object.fromEntries(Object.entries(SEES).map(([k, v]) => [k, v.includes(a.role)])),
    settings: plantSettings(),
    plants: plants.list().filter((p) => !scope.length || scope.includes(p.id)),
    allPlants: a.role === "owner" ? plants.list() : undefined,
    brands: brands.list(true), materials: materials.list(), packs: packs.list(),
    products: products.list().map((p) => (prices ? p : { ...p, mrp: 0 })),
    clients: clientParties(),
    suppliers: vendors.list().filter((v) => !v.archived).map((v) => ({ id: v.id, name: v.name })),
    users: a.role === "owner" ? db.user.findAll().filter((u) => u.active && u.role !== "admin").map((u) => ({ id: u.id, name: u.name, plants: plants.forUser(u.id) })) : undefined,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
