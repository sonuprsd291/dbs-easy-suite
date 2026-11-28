import { runInventoryLinks } from "@/lib/inventory-links";
import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { cleanItem, items, locations, recordMove } from "@/lib/inventory-db";
import { purchases } from "@/lib/inventory-purchase";
import { alertLow, bad, isDate, requireInventory, shapeItem, todayIso } from "@/lib/inventory-api";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireInventory(req, "read");
  if ("error" in auth) return auth.error;
  await runInventoryLinks();
  const sp = req.nextUrl.searchParams;
  const list = items.list({ all: sp.get("all") === "1", q: sp.get("q") ?? "" });
  return NextResponse.json({ items: list.map((i) => shapeItem(i, auth.role)), untracked: items.untrackedCount(), onOrder: purchases.onOrder() });
}

/** New item, with optional opening stock per location: { opening: [{ locationId, qty }], openingDate } */
export async function POST(req: NextRequest) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v = cleanItem(b);
  if ("error" in v) return bad(v.error);
  const opening = (Array.isArray(b.opening) ? b.opening : []).map((o: { locationId?: unknown; qty?: unknown }) => ({ locationId: String(o?.locationId ?? ""), qty: Number(o?.qty) }))
    .filter((o) => o.qty > 0);
  if (opening.some((o) => !Number.isFinite(o.qty) || !locations.get(o.locationId)?.active)) return bad("Check the opening stock: pick a location and a quantity");
  if (opening.length && !v.value.trackStock) return bad("Turn on stock tracking to add opening stock");
  if (opening.length && v.value.tracking !== "none") return bad(`Add this item's stock with Record stock → Stock in, so you can enter its ${v.value.tracking === "serial" ? "serial numbers" : "batch numbers"}`);
  const it = items.create(v.value);
  const date = isDate(b.openingDate) ? b.openingDate : todayIso();
  for (const o of opening) {
    const r = recordMove({ kind: "opening", date, locationId: o.locationId, lines: [{ itemId: it.id, qty: o.qty }], note: "Opening stock" }, auth.user.id);
    if ("error" in r) return bad(r.error);
  }
  audit(auth.user.id, "inventory.item.create", it.name);
  const full = items.get(it.id)!;
  if (full.low && full.reorderLevel > 0) alertLow([{ id: full.id, name: full.name, qty: full.qty, level: full.reorderLevel, unit: full.unit }]);
  return NextResponse.json(shapeItem(full, auth.role), { status: 201 });
}
