import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { changes, diffOf, dispatches, materialCheck, orders, products, runs } from "@/lib/packs/bottling/db";
import { bad, can, inPlant, requirePlant, seesPrices } from "@/lib/packs/bottling/access";
import { trackerRow } from "@/lib/packs/bottling/reports";
import { cleanOrder, confirmOrder, raisePurchase } from "@/lib/packs/bottling/orders-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const a = requirePlant(req, undefined, "orders");
  if ("error" in a) return a.error;
  const o = orders.get((await params).id);
  if (!o || !inPlant(a.scope, o.locationId)) return bad("Order not found", 404);
  return NextResponse.json({ order: { ...o, rate: seesPrices(a.role) ? o.rate : 0 }, track: trackerRow(o), check: materialCheck(o), runs: runs.list({ orderId: o.id }), dispatches: dispatches.list({ orderId: o.id }) });
}

/** { action: "edit" | "confirm" | "close" | "cancel" | "raise_po", ...fields } */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const id = (await params).id;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const a = requirePlant(req, b.action === "raise_po" ? "purchase" : "order");
  if ("error" in a) return a.error;
  const o = orders.get(id);
  if (!o || !inPlant(a.scope, o.locationId)) return bad("Order not found", 404);
  const log = (what: string) => audit(a.user.id, `bottling.order.${what}`, o.ref);
  switch (b.action) {
    case "edit": {
      if (["closed", "cancelled"].includes(o.status)) return bad("A closed or cancelled order can't be changed");
      const c = cleanOrder({ ...o, ...b });
      if ("error" in c) return bad(c.error!);
      if (!["draft", "confirmed", "ready"].includes(o.status) && c.v!.productId !== o.productId) return bad("Production has started on this order: the product can't be changed");
      const r = orders.update(id, { ...c.v!, locationId: o.locationId }); orders.refresh(id); log("edit");
      const named = (v: Record<string, unknown>) => ({ ...v, product: products.get(String(v.productId))?.name ?? "", rate: Number(v.rate ?? 0) / 100 });
      changes.add("order", id, a.user.id, diffOf(named(o), named(orders.get(id) ?? r), { date: "Date", party: "Party", product: "Product", bottles: "Quantity", rate: "Rate", deliverTo: "Deliver to", materialBy: "Material by", requiredDate: "Required by", notes: "Notes" }));
      return NextResponse.json({ order: orders.get(id) ?? r, warning: c.warning });
    }
    case "confirm": if (o.status !== "draft") return bad("Already confirmed"); log("confirm"); return NextResponse.json(confirmOrder(id, a.user.id));
    case "raise_po": if (!can(a.role, "purchase") && !can(a.role, "order")) return bad("Not allowed", 403); log("raise_po"); return NextResponse.json(raisePurchase(o, a.user.id));
    case "close": if (!["dispatched", "part_dispatched", "packed"].includes(o.status)) return bad("Close an order once it's dispatched (or the client confirms delivery)"); orders.setStatus(id, "closed"); log("close"); return NextResponse.json({ ok: true });
    case "cancel": if (runs.list({ orderId: id }).some((r) => r.status === "approved") || dispatches.list({ orderId: id }).some((d) => d.status === "done")) return bad("Production or dispatch is booked on this order: close it instead"); orders.setStatus(id, "cancelled"); log("cancel"); return NextResponse.json({ ok: true });
  }
  return bad("Unknown action");
}
