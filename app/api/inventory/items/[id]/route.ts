import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { cleanItem, items, listMoves } from "@/lib/inventory-db";
import { bad, requireInventory, seesCost, shapeItem } from "@/lib/inventory-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireInventory(req, "read");
  if ("error" in auth) return auth.error;
  const it = items.get((await params).id);
  if (!it || !it.active) return bad("Item not found", 404);
  const moves = listMoves({ itemId: it.id, limit: 300 }).map((m) => (seesCost(auth.role) ? m : { ...m, costRate: 0 }));
  return NextResponse.json({ item: shapeItem(it, auth.role), moves });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  const prev = items.get((await params).id);
  if (!prev || !prev.active) return bad("Item not found", 404);
  const v = cleanItem((await req.json().catch(() => ({}))) as Record<string, unknown>, prev);
  if ("error" in v) return bad(v.error);
  if (!v.value.trackStock && Math.abs(prev.qty) > 1e-9) return bad("This item has stock. Adjust it to 0 before you stop tracking it.");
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
