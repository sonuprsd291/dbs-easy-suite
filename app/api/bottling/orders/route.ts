import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { materialCheck, orders } from "@/lib/packs/bottling/db";
import { bad, inPlant, requirePlant, seesPrices } from "@/lib/packs/bottling/access";
import { trackerRow } from "@/lib/packs/bottling/reports";
import { cleanOrder, confirmOrder } from "@/lib/packs/bottling/orders-api";

export async function GET(req: NextRequest) {
  await connection();
  const a = requirePlant(req, undefined, "orders");
  if ("error" in a) return a.error;
  const list = orders.list({ status: req.nextUrl.searchParams.get("status") || undefined, locationIds: a.scope });
  return NextResponse.json({ orders: list.map((o) => ({ ...o, rate: seesPrices(a.role) ? o.rate : 0, track: trackerRow(o), ready: !["draft", "closed", "cancelled"].includes(o.status) ? !materialCheck(o).short.length : null })) });
}

export async function POST(req: NextRequest) {
  const a = requirePlant(req, "order");
  if ("error" in a) return a.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const c = cleanOrder(b);
  if ("error" in c) return bad(c.error!);
  if (!inPlant(a.scope, c.v!.locationId) || !c.v!.locationId) return bad("Choose your plant");
  const o = orders.create({ ...c.v!, createdBy: a.user.id });
  audit(a.user.id, "bottling.order.create", `${o.ref} · ${o.party}`);
  const r = b.confirm ? confirmOrder(o.id, a.user.id) : { order: o, purchase: null };
  return NextResponse.json({ ...r, warning: c.warning }, { status: 201 });
}
