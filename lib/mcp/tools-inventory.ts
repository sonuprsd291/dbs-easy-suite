/** MCP tools for DBS Easy Inventory: items, stock by location, movements, reorders and purchase orders. */
import { S, ToolError, findOne, isDate, limitOf, must, num, pick, rupees, str, type Ctx, type Tool } from "./shared";

import * as dashboardRoute from "@/app/api/inventory/dashboard/route";
import * as itemsRoute from "@/app/api/inventory/items/route";
import * as itemRoute from "@/app/api/inventory/items/[id]/route";
import * as movesRoute from "@/app/api/inventory/moves/route";
import * as reorderRoute from "@/app/api/inventory/reorder/route";
import * as locationsRoute from "@/app/api/inventory/locations/route";
import * as purchasesRoute from "@/app/api/inventory/purchases/route";

type Item = Record<string, unknown> & { id: string; name: string; sku: string | null; barcode?: string | null; qty: number; value: number; byLocation: Record<string, number>; low: boolean; rate: number; costRate: number; reorderLevel: number };
type Location = { id: string; name: string; active?: boolean };
type Move = Record<string, unknown> & { id: string; itemName: string; qty: number; costRate: number };

const q3 = (n: unknown) => Math.round((Number(n) || 0) * 1000) / 1000;
async function locations(ctx: Ctx) { return (must(await ctx.call(locationsRoute.GET, "/api/inventory/locations")) as { locations: Location[] }).locations; }
async function items(ctx: Ctx, q = "", all = false) { return (must(await ctx.call(itemsRoute.GET, "/api/inventory/items", { query: { q: q || undefined, all: all ? "1" : undefined } })) as { items: Item[] }).items; }
async function itemId(ctx: Ctx, v: string) { return findOne(await items(ctx, "", true), v, "item", (i) => [i.name, i.sku, i.barcode]).id; }
const locationId = (list: Location[], v: string) => findOne(list, v, "location", (l) => [l.name]).id;

const itemOut = (ctx: Ctx, i: Item, locs: Map<string, string>) => ({
  id: i.id, name: i.name, ...pick(i, ["sku", "unit", "category", "hsn", "tracking", "supplierId"]), in_stock: q3(i.qty), reorder_level: i.reorderLevel, low: i.low,
  by_location: Object.fromEntries(Object.entries(i.byLocation ?? {}).filter(([, q]) => q).map(([id, q]) => [locs.get(id) ?? id, q3(q)])),
  price_rupees: rupees(i.rate), cost_rupees: rupees(i.costRate), stock_value_rupees: rupees(i.value), gst_rate: i.gstRate, url: `${ctx.origin}/inventory/items/${i.id}`,
});
const moveOut = (m: Move) => ({ ...pick(m, ["id", "number", "date", "kind", "itemName", "locationName", "unit", "batchNo", "expiry", "note", "userName", "refType"]), qty: q3(m.qty), balance_after: q3(m.balance), cost_rupees: rupees(m.costRate), serials: Array.isArray(m.serials) && m.serials.length ? m.serials : undefined });

export const INVENTORY_TOOLS: Tool[] = [
  {
    name: "inventory_overview", title: "Inventory overview", app: "inventory", readOnly: true,
    description: "Stock at a glance: items tracked, stock value, out-of-stock and low items, value per location, this month's in/out, purchase orders by status, items expiring soon.",
    input: S.obj({}),
    run: async (ctx) => {
      const o = must(await ctx.call(dashboardRoute.GET, "/api/inventory/dashboard")) as Record<string, unknown>;
      const m = (o.month ?? {}) as Record<string, number>;
      return {
        items_tracked: o.tracked, stock_value_rupees: rupees(Number(o.value) || 0), out_of_stock: o.outOfStock, low_count: o.lowCount,
        low: ((o.low as Record<string, unknown>[]) ?? []).map((i) => ({ ...pick(i, ["id", "name", "sku", "unit"]), in_stock: q3(i.qty), reorder_level: i.reorderLevel })),
        locations: ((o.locations as Record<string, unknown>[]) ?? []).map((l) => ({ name: l.name, items: l.items, value_rupees: rupees(Number(l.value) || 0) })),
        last_30_days_rupees: { stock_in: rupees(m.inValue || 0), stock_out: rupees(m.outValue || 0), adjustments: rupees(m.adjustValue || 0) },
        purchase_orders: o.orders, expiring: ((o.expiring as Record<string, unknown>[]) ?? []).slice(0, 20).map((b) => pick(b, ["itemName", "batchNo", "expiry", "qty", "expired", "locationName"])),
        untracked_products: o.untracked, url: `${ctx.origin}/inventory`,
      };
    },
  },
  {
    name: "search_items", title: "Search items", app: "inventory", readOnly: true,
    description: "Stock items with quantity on hand, per location, prices and whether they're low. Match by name, SKU or barcode.",
    input: S.obj({
      query: S.str("Text to match"), low_only: S.bool("Only items at or below their reorder level"),
      include_untracked: S.bool("Include products whose stock isn't tracked (default false)"),
      limit: S.int("Max results (default 25, max 100)", { minimum: 1, maximum: 100 }),
    }),
    run: async (ctx, a) => {
      const [list, locs] = await Promise.all([items(ctx, str(a.query), !!a.include_untracked), locations(ctx)]);
      const names = new Map(locs.map((l) => [l.id, l.name]));
      const hits = a.low_only ? list.filter((i) => i.low) : list;
      return { total: hits.length, items: hits.slice(0, limitOf(a.limit, 25)).map((i) => itemOut(ctx, i, names)) };
    },
  },
  {
    name: "get_item", title: "Get an item", app: "inventory", readOnly: true,
    description: "One item with stock per location, what's on order and its latest movements.",
    input: S.obj({ item: S.str("The item's id, name, SKU or barcode") }, ["item"]),
    run: async (ctx, a) => {
      const id = await itemId(ctx, str(a.item));
      const [r, locs] = await Promise.all([must(await ctx.call(itemRoute.GET, `/api/inventory/items/${id}`, { params: { id } })) as { item: Item; moves: Move[]; onOrder: number; orders: Record<string, unknown>[] }, locations(ctx)]);
      return { ...itemOut(ctx, r.item, new Map(locs.map((l) => [l.id, l.name]))), on_order: q3(r.onOrder),
        open_orders: r.orders.map((o) => pick(o, ["id", "ref", "vendorName", "status", "expectedDate"])), moves: r.moves.slice(0, 30).map(moveOut) };
    },
  },
  {
    name: "list_stock_moves", title: "Stock movements", app: "inventory", readOnly: true,
    description: "Stock in, out, transfers, adjustments and goods received, newest first. Filter by item, location, kind or dates.",
    input: S.obj({
      item: S.str("Item id, name or SKU"), location: S.str("Location id or name"),
      kind: S.str("opening, in, purchase, out, adjust, transfer or reversal", { enum: ["opening", "in", "purchase", "out", "adjust", "transfer", "reversal"] }),
      from: S.date("From"), to: S.date("To"), limit: S.int("Max results (default 50, max 500)", { minimum: 1, maximum: 500 }),
    }),
    run: async (ctx, a) => {
      const query: Record<string, string | number | undefined> = { kind: str(a.kind) || undefined, from: isDate(a.from) ? a.from : undefined, to: isDate(a.to) ? a.to : undefined, limit: limitOf(a.limit, 50, 500) };
      if (str(a.item)) query.itemId = await itemId(ctx, str(a.item));
      if (str(a.location)) query.locationId = locationId(await locations(ctx), str(a.location));
      const r = must(await ctx.call(movesRoute.GET, "/api/inventory/moves", { query })) as { moves: Move[] };
      return { total: r.moves.length, moves: r.moves.map(moveOut) };
    },
  },
  {
    name: "reorder_list", title: "What to reorder", app: "inventory", readOnly: true,
    description: "Items at or below their reorder level (or out of stock) with a suggested quantity, what's already on order and their usual supplier.",
    input: S.obj({}),
    run: async (ctx) => {
      const r = must(await ctx.call(reorderRoute.GET, "/api/inventory/reorder")) as { items: Record<string, unknown>[] };
      return r.items.map((x) => ({ ...pick(x, ["id", "name", "sku", "unit", "supplierName", "supplierId"]), in_stock: q3(x.qty), reorder_level: x.reorderLevel, on_order: q3(x.onOrder), suggested_qty: q3(x.suggest), cost_rupees: rupees(Number(x.costRate) || 0) }));
    },
  },
  {
    name: "list_locations", title: "Stock locations", app: "inventory", readOnly: true,
    description: "Warehouses, shops and other places stock is kept.",
    input: S.obj({}),
    run: async (ctx) => (await locations(ctx)).map((l) => pick(l as unknown as Record<string, unknown>, ["id", "name", "kind", "address", "branchId"])),
  },
  {
    name: "list_purchase_orders", title: "Purchase orders", app: "inventory", readOnly: true,
    description: "Purchase orders to suppliers, with their status and amounts in rupees.",
    input: S.obj({
      status: S.str("open (default: not received or cancelled), or draft, pending, ordered, partial, received, cancelled"),
      query: S.str("PO reference or supplier name"), limit: S.int("Max results (default 25, max 100)", { minimum: 1, maximum: 100 }),
    }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(purchasesRoute.GET, "/api/inventory/purchases", { query: { status: str(a.status) || "open", q: str(a.query) || undefined } })) as { orders: Record<string, unknown>[]; counts: unknown };
      return { total: r.orders.length, counts: r.counts, orders: r.orders.slice(0, limitOf(a.limit, 25)).map((o) => ({
        ...pick(o, ["id", "ref", "vendorName", "status", "date", "expectedDate", "note"]), total_rupees: rupees(Number(o.total) || 0), to_bill_rupees: rupees(Number(o.toBill) || 0),
        lines: ((o.lines as Record<string, unknown>[]) ?? []).map((l) => ({ ...pick(l, ["itemName", "unit"]), qty: q3(l.qty), received: q3(l.received), rate_rupees: rupees(Number(l.rate) || 0) })),
        url: `${ctx.origin}/inventory/purchases/${o.id}`,
      })) };
    },
  },
  {
    name: "record_stock_move", title: "Record stock in / out / transfer", app: "inventory", readOnly: false,
    description: "Book stock in, stock out, a transfer between locations, or (managers) a count adjustment. Serial- or batch-tracked items need their numbers: use the app for those.",
    input: S.obj({
      kind: S.str("in, out, transfer or adjust (adjust sets the counted quantity)", { enum: ["in", "out", "transfer", "adjust"] }),
      location: S.str("Location id or name (where stock goes in, comes out of, or moves from)"),
      to_location: S.str("For a transfer: where it goes"),
      lines: { type: "array", minItems: 1, description: "Items and quantities", items: S.obj({
        item: S.str("Item id, name or SKU"), qty: S.num("Quantity (for adjust: the counted quantity)"), cost_rupees: S.num("Cost per unit in rupees (stock in, managers)"),
      }, ["item", "qty"]) },
      date: S.date("When (default today)"), note: S.str("Reason or reference"),
    }, ["kind", "location", "lines"]),
    run: async (ctx, a) => {
      const [list, locs] = await Promise.all([items(ctx, "", true), locations(ctx)]);
      const lines = ((Array.isArray(a.lines) ? a.lines : []) as Record<string, unknown>[]).map((l) => {
        const it = findOne(list, str(l.item), "item", (i) => [i.name, i.sku, i.barcode]);
        if (it.tracking && it.tracking !== "none") throw new ToolError(`${it.name} is ${it.tracking}-tracked: record its stock in the app so the numbers are captured`);
        return { itemId: it.id, qty: Number(l.qty), ...(num(l.cost_rupees) !== undefined ? { costRate: Math.round(Number(l.cost_rupees) * 100) } : {}) };
      });
      if (str(a.date) && !isDate(str(a.date))) throw new ToolError("date must be YYYY-MM-DD");
      const body = { kind: str(a.kind), locationId: locationId(locs, str(a.location)), toLocationId: str(a.to_location) ? locationId(locs, str(a.to_location)) : undefined,
        date: str(a.date) || undefined, note: str(a.note) || undefined, lines };
      const r = must(await ctx.call(movesRoute.POST, "/api/inventory/moves", { method: "POST", body })) as { number: number; low: number };
      return { recorded: true, number: r.number, items: lines.length, now_low: r.low, url: `${ctx.origin}/inventory/history` };
    },
  },
];
