import { NextRequest, NextResponse, connection } from "next/server";
import { dashboard } from "@/lib/packs/bottling/reports";
import { isDate, requirePlant, seesPrices } from "@/lib/packs/bottling/access";
import { istToday } from "@/lib/packs/bottling/db";

export async function GET(req: NextRequest) {
  await connection();
  const a = requirePlant(req);
  if ("error" in a) return a.error;
  const sp = req.nextUrl.searchParams;
  const to = isDate(sp.get("to")) ? sp.get("to")! : istToday();
  const from = isDate(sp.get("from")) ? sp.get("from")! : to.slice(0, 8) + "01";
  const d = dashboard(a.scope, sp.get("plant") || null, from, to);
  return NextResponse.json({ ...d, prices: seesPrices(a.role) });
}
