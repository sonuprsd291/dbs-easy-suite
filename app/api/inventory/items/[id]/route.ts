import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { cleanItem, items, listMoves } from "@/lib/inventory-db";
import { bad, requireInventory, seesCost, shapeItem, shapePO } from "@/lib/inventory-api";
import { purchases } from "@/lib/inventory-purchase";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireInventory(req, "read");
  if ("error" in auth) return auth.error;
  const it = items.get((await params).id);
  if (!it || !it.active) return bad("Item not found", 404);
  const moves = listMoves({ itemId: it.id, limit: 300 }).map((m) => (seesCost(auth.role) ? m : { ...m, costRate: 0 }));
  const orders = purchases.list({ itemId: it.id, status: "open" }).map((p) => shapePO(p, auth.role)).map((p) => ({ id: p.id, ref: p.ref, vendorName: p.vendorName, status: p.status, expectedDate: p.expectedDate, line: p.lines.find((l) => l.itemId === it.id) }));
  return NextResponse.json({ item: shapeItem(it, auth.role), moves, onOrder: purchases.onOrder()[it.id] ?? 0, orders });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  const prev = items.get((await params).id);
  if (!prev || !prev.active) return bad("Item not found", 404);
  const v = cleanItem((await req.json().catch(() => ({}))) as Record<string, unknown>, prev);
  if ("error" in v) return bad(v.error);
  if (!v.value.trackStock && Math.abs(prev.qty) > 1e-9) return bad("This item has stock. Adjust it to 0 before you stop tracking it.");
  if (v.value.tracking !== prev.tracking && Math.abs(prev.qty) > 1e-9) return bad("Serial or batch tracking can only change while the item has no stock. Take it to 0 first, change it, then book the stock in again with its numbers.");
  const it = items.update(prev.id, v.value)!;
  const changed = (Object.keys(v.value) as (keyof typeof v.value)[]).filter((k) => v.value[k] !== prev[k]);
  if (changed.length) audit(auth.user.id, "inventory.item.update", `${it.name}: ${changed.join(", ")}`);
  return NextResponse.json(shapeItem(it, auth.role));
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  const it = items.get((await params).id);
  if (!it || !it.active) return bad("Item not found", 404);
  const err = items.archive(it.id);
  if (err) return bad(err);
  audit(auth.user.id, "inventory.item.archive", it.name);
  return NextResponse.json({ ok: true });
}
