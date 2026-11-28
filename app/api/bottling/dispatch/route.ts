import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { alertLow } from "@/lib/inventory-api";
import { dispatches, orders, products } from "@/lib/packs/bottling/db";
import { plantFiles } from "@/lib/packs/bottling/files";
import { backdateError, bad, inPlant, int, isDate, requirePlant } from "@/lib/packs/bottling/access";

export async function GET(req: NextRequest) {
  await connection();
  const a = requirePlant(req, undefined, "dispatch");
  if ("error" in a) return a.error;
  const sp = req.nextUrl.searchParams;
  const list = dispatches.list({ locationIds: a.scope, from: isDate(sp.get("from")) ? sp.get("from")! : undefined, to: isDate(sp.get("to")) ? sp.get("to")! : undefined });
  const photos = plantFiles.byRefs("disp");
  return NextResponse.json({ dispatches: list.map((x) => { const p = products.get(x.productId); return { ...x, photos: (photos.get(x.id) ?? []).map((f) => ({ id: f.id, kind: f.kind })), product: p?.name ?? "", perBox: p?.perBox ?? 1, order: x.orderId ? orders.get(x.orderId)?.ref ?? null : null, party: x.orderId ? orders.get(x.orderId)?.party ?? null : null }; }) });
}

export async function POST(req: NextRequest) {
  const a = requirePlant(req, "dispatch");
  if ("error" in a) return a.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const o = b.orderId ? orders.get(String(b.orderId)) : null;
  if (b.orderId && !o) return bad("Order not found");
  const loc = o?.locationId ?? String(b.locationId ?? "");
  if (!loc || !inPlant(a.scope, loc)) return bad("Choose your plant");
  const boxes = int(b.boxes ?? 0), damaged = int(b.damaged ?? 0);
  if (Number.isNaN(boxes) || Number.isNaN(damaged)) return bad("Boxes must be whole numbers");
  const date = isDate(b.date) ? (b.date as string) : new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const back = backdateError(a.role, date); if (back) return bad(back);
  const s = (k: string, n = 120) => (typeof b[k] === "string" ? (b[k] as string).trim().slice(0, n) || null : null);
  const r = dispatches.create({ date, locationId: loc, orderId: o?.id ?? null, productId: o?.productId ?? String(b.productId ?? ""), boxes, damaged, vehicle: s("vehicle", 30), driver: s("driver", 80), deliverTo: s("deliverTo", 200) ?? o?.deliverTo ?? null, invoiceNo: s("invoiceNo", 60) }, a.user.id);
  if ("error" in r) return bad(r.error);
  audit(a.user.id, "bottling.dispatch", `${r.d.challan} · ${boxes} boxes`);
  alertLow(r.low);
  return NextResponse.json({ dispatch: r.d }, { status: 201 });
}
