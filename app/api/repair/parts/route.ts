import { NextRequest, NextResponse, connection } from "next/server";
import { requireUser } from "@/lib/auth";
import { enabledModules } from "@/lib/licence";
import { items } from "@/lib/inventory-db";

/** Parts in stock, for the repair job's parts list (anyone working jobs; only while Inventory is on). Rates in rupees. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (!enabledModules().includes("inventory")) return NextResponse.json({ parts: [] });
  return NextResponse.json({ parts: items.list().map((i) => ({ name: i.name, rate: i.rate / 100, qty: i.qty, unit: i.unit, serial: i.tracking === "serial" })) });
}
