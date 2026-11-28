import { runInventoryLinks } from "@/lib/inventory-links";
import { NextRequest, NextResponse, connection } from "next/server";
import { overview } from "@/lib/inventory-db";
import { purchases } from "@/lib/inventory-purchase";
import { requireInventory, seesCost } from "@/lib/inventory-api";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireInventory(req, "read");
  if ("error" in auth) return auth.error;
  await runInventoryLinks();
  const o = { ...overview(), orders: purchases.counts() };
  if (seesCost(auth.role)) return NextResponse.json(o);
  return NextResponse.json({ ...o, value: 0, locations: o.locations.map((l) => ({ ...l, value: 0 })), month: { inValue: 0, outValue: 0, adjustValue: 0 }, recent: o.recent.map((m) => ({ ...m, costRate: 0 })) });
}
