import { NextRequest, NextResponse, connection } from "next/server";
import { vendors } from "@/lib/accounts-db";
import { reorderPlan } from "@/lib/inventory-purchase";
import { requireInventory, seesCost } from "@/lib/inventory-api";

/** Items to reorder, with a suggested quantity and their supplier. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireInventory(req, "read");
  if ("error" in auth) return auth.error;
  const plan = reorderPlan().map((x) => ({ ...x, costRate: seesCost(auth.role) ? x.costRate : 0, supplierName: x.supplierId ? vendors.get(x.supplierId)?.name ?? null : null }));
  return NextResponse.json({ items: plan });
}
