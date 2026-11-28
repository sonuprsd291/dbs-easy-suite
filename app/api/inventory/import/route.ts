import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { cleanItem, items, locations, recordMove } from "@/lib/inventory-db";
import { alertLow, bad, isDate, requireInventory, todayIso } from "@/lib/inventory-api";

/**
 * Items from a spreadsheet: { rows: [{ name, sku, hsn, unit, category, rate, costRate, gstRate, reorderLevel, qty }], locationId, date }.
 * Prices in paise. A row whose SKU (or else name) matches an item updates it; others are new. qty > 0 is booked as opening stock.
 */
export async function POST(req: NextRequest) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as { rows?: unknown; locationId?: unknown; date?: unknown };
  const rows = Array.isArray(b.rows) ? (b.rows as Record<string, unknown>[]).slice(0, 5000) : [];
  if (!rows.length) return bad("The file has no rows");
  const loc = locations.get(String(b.locationId ?? ""));
  if (!loc?.active) return bad("Pick the location for the opening stock");
  const date = isDate(b.date) ? b.date : todayIso();
  const all = items.list({ all: true });
  const errors: string[] = [];
  let created = 0, updated = 0;
  const opening: { itemId: string; qty: number }[] = [];
  rows.forEach((row, i) => {
    const sku = typeof row.sku === "string" ? row.sku.trim().toLowerCase() : "";
    const name = typeof row.name === "string" ? row.name.trim().toLowerCase() : "";
    const prev = all.find((x) => (sku && x.sku?.toLowerCase() === sku)) ?? all.find((x) => name && x.name.toLowerCase() === name);
    const given = Object.fromEntries(Object.entries(row).filter(([, v]) => v !== "" && v !== null && v !== undefined));
    const v = cleanItem({ ...given, trackStock: true }, prev);
    if ("error" in v) { errors.push(`Row ${i + 2}: ${v.error}`); return; }
    const it = prev ? items.update(prev.id, v.value)! : items.create(v.value);
    if (prev) updated++; else { created++; all.push(items.get(it.id)!); }
    const qty = Number(row.qty);
    if (Number.isFinite(qty) && qty > 0) {
      if (it.tracking !== "none") { errors.push(`Row ${i + 2}: ${it.name} needs ${it.tracking === "serial" ? "serial" : "batch"} numbers: add its stock with Stock in`); return; }
      opening.push({ itemId: it.id, qty });
    }
  });
  let low = 0;
  if (opening.length) {
    const r = recordMove({ kind: "opening", date, locationId: loc.id, lines: opening, note: "Imported opening stock" }, auth.user.id);
    if ("error" in r) errors.push(r.error); else { alertLow(r.low); low = r.low.length; }
  }
  audit(auth.user.id, "inventory.import", `${created} new, ${updated} updated, ${opening.length} with stock`);
  return NextResponse.json({ ok: true, created, updated, withStock: opening.length, low, errors: errors.slice(0, 50) });
}
