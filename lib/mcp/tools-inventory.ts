/** MCP tools: Inventory and manufacturing. Store staff get no costs: the API sends 0, which is left out here. */
import * as dashboardRoute from "@/app/api/inventory/dashboard/route";
import * as metaRoute from "@/app/api/inventory/meta/route";
import * as itemsRoute from "@/app/api/inventory/items/route";
import * as itemRoute from "@/app/api/inventory/items/[id]/route";
import * as movesRoute from "@/app/api/inventory/moves/route";
import * as reorderRoute from "@/app/api/inventory/reorder/route";
import * as suppliersRoute from "@/app/api/inventory/suppliers/route";
import * as purchasesRoute from "@/app/api/inventory/purchases/route";
import * as purchaseRoute from "@/app/api/inventory/purchases/[id]/route";
import * as receiveRoute from "@/app/api/inventory/purchases/[id]/receive/route";
import * as serialsRoute from "@/app/api/inventory/serials/route";
import * as productionRoute from "@/app/api/inventory/production/route";
import * as workOrderRoute from "@/app/api/inventory/production/[id]/route";
import { S, ToolError, byName, money, must, num, omit, paise, pick, rupees, str, top, type Ctx, type Row, type Tool } from "./kit";

type Meta = { role: string; seesCost: boolean; locations: { id: string; name: string }[] };
const meta = async (ctx: Ctx) => must(await ctx.call(metaRoute.GET, "/api/inventory/meta")) as Meta;
/** Costs in rupees, or left out for people who don't see them */
const cost = (m: Meta, v: unknown, keys: string[]) => (m.seesCost ? money(v, keys) : omit(v, keys));
const place = (m: Meta, v: unknown) => (str(v) ? byName(m.locations, str(v), "location") : m.locations[0]);
const itemOut = (ctx: Ctx, m: Meta, i: Row) => ({
  ...pick(i, ["id", "name", "sku", "barcode", "category", "unit", "hsn", "description", "qty", "reorderLevel", "low"]), ...(i.tracking && i.tracking !== "none" ? { tracking: i.tracking } : {}),
  price_rupees: rupees(Number(i.rate)), gst_rate: i.gstRate, ...(m.seesCost ? { cost_rupees: rupees(Number(i.costRate)), stock_value_rupees: rupees(Number(i.value)) } : {}),
  by_location: Object.fromEntries(Object.entries((i.byLocation ?? {}) as Record<string, number>).filter(([, q]) => q).map(([id, q]) => [m.locations.find((l) => l.id === id)?.name ?? id, q])), url: `${ctx.origin}/inventory/items/${i.id}`,
});
const moveOut = (m: Meta, x: Row) => cost(m, pick(x, ["id", "number", "date", "kind", "itemId", "itemName", "locationName", "qty", "balance", "unit", "batchNo", "expiry", "serials", "note", "userName", "costRate"]), ["costRate"]) as Row;
const poOut = (ctx: Ctx, m: Meta, p: Row) => ({
  ...(cost(m, { ...pick(p, ["id", "ref", "vendorId", "vendorName", "date", "expectedDate", "status", "overdue", "locationName", "notes", "subtotal", "tax", "total"]),
    lines: ((p.lines ?? []) as Row[]).map((l) => pick(l, ["id", "itemId", "name", "qty", "received", "unit", "rate", "gstRate"])) }, ["subtotal", "tax", "total", "rate"]) as Row), url: `${ctx.origin}/inventory/purchases/${p.id}`,
});
const woOut = (ctx: Ctx, m: Meta, w: Row) => ({ ...(cost(m, pick(w, ["id", "ref", "itemName", "unit", "qty", "produced", "status", "dueDate", "overdue", "locationName", "notes", "cost"]), ["cost"]) as Row), url: `${ctx.origin}/inventory/production/${w.id}` });

export const INVENTORY_TOOLS: Tool[] = [
  {
    name: "inventory_summary", title: "Inventory summary", app: "inventory", readOnly: true,
    description: "Stock at a glance: items tracked, out of stock and low, batches expiring soon, stock value by location, movement in the last 30 days and open purchase orders.",
    input: S.obj({}),
    run: async (ctx) => {
      const [d, m] = await Promise.all([ctx.call(dashboardRoute.GET, "/api/inventory/dashboard").then(must) as Promise<Row & { recent: Row[] }>, meta(ctx)]);
      return { ...(cost(m, omit(d, ["recent", "uses"]), ["value", "month", "costRate"]) as Row), recent: d.recent.slice(0, 15).map((x) => moveOut(m, x)) };
    },
  },
  {
    name: "search_items", title: "Search stock items", app: "inventory", readOnly: true,
    description: "Items with their stock in each location, price and reorder level. Match by name, SKU or barcode.",
    input: S.obj({ query: S.str("Text to match"), low_only: S.bool("Only items that are low or out of stock"), limit: S.limit(50, 200) }),
    run: async (ctx, a) => {
      const [r, m] = await Promise.all([ctx.call(itemsRoute.GET, "/api/inventory/items", { query: { q: str(a.query) } }).then(must) as Promise<{ items: Row[]; onOrder: Record<string, number> }>, meta(ctx)]);
      const t = top(a.low_only ? r.items.filter((i) => i.low) : r.items, a.limit, 50, 200);
      return { total: t.total, items: t.rows.map((i) => ({ ...itemOut(ctx, m, i), on_order: r.onOrder[String(i.id)] ?? 0 })) };
    },
  },
  {
    name: "get_item", title: "Get a stock item", app: "inventory", readOnly: true,
    description: "One item with its stock, latest movements and open purchase orders.",
    input: S.obj({ item_id: S.str("The item's id") }, ["item_id"]),
    run: async (ctx, a) => {
      const id = str(a.item_id);
      const [r, m] = await Promise.all([ctx.call(itemRoute.GET, `/api/inventory/items/${id}`, { params: { id } }).then(must) as Promise<{ item: Row; moves: Row[]; onOrder: number; orders: Row[] }>, meta(ctx)]);
      return { ...itemOut(ctx, m, r.item), on_order: r.onOrder, movements: r.moves.slice(0, 50).map((x) => moveOut(m, x)), purchase_orders: r.orders.map((o) => pick(o, ["id", "ref", "vendorName", "status", "expectedDate"])) };
    },
  },
  {
    name: "create_item", title: "Add a stock item", app: "inventory", readOnly: false,
    description: "Add an item to Inventory. For inventory managers. Add its stock afterwards with record_stock.",
    input: S.obj({ name: S.str("Item name"), sku: S.str("SKU"), category: S.str("Category"), unit: S.str("Unit, e.g. pcs, kg"), hsn: S.str("HSN code"), description: S.str("Description"), price_rupees: S.num("Selling price in rupees, before GST"), cost_rupees: S.num("Cost in rupees"), gst_rate: S.num("GST % (default 18)"), reorder_level: S.num("Warn when stock falls to this") }, ["name"]),
    run: async (ctx, a) => {
      const body: Row = { ...pick(a, ["name", "sku", "category", "unit", "hsn", "description"]), gstRate: num(a.gst_rate), reorderLevel: num(a.reorder_level) };
      if (a.price_rupees !== undefined) body.rate = paise(a.price_rupees, "Price");
      if (a.cost_rupees !== undefined) body.costRate = paise(a.cost_rupees, "Cost");
      const i = must(await ctx.call(itemsRoute.POST, "/api/inventory/items", { method: "POST", body })) as Row;
      return { created: true, ...itemOut(ctx, await meta(ctx), i) };
    },
  },
  {
    name: "list_stock_movements", title: "Stock movements", app: "inventory", readOnly: true,
    description: "The stock history: goods in, out, transfers, adjustments and receipts, newest first.",
    input: S.obj({ item_id: S.str("Only this item"), location: S.str("Only this location (name or id)"), from: S.str("Start date YYYY-MM-DD"), to: S.str("End date YYYY-MM-DD"), limit: S.limit(100, 500) }),
    run: async (ctx, a) => {
      const m = await meta(ctx);
      const r = must(await ctx.call(movesRoute.GET, "/api/inventory/moves", { query: { itemId: str(a.item_id), locationId: str(a.location) ? place(m, a.location).id : undefined, from: str(a.from), to: str(a.to) } })) as { moves: Row[] };
      return top(r.moves, a.limit, 100, 500).rows.map((x) => moveOut(m, x));
    },
  },
  {
    name: "record_stock", title: "Record stock in, out or moved", app: "inventory", readOnly: false,
    description: "Book stock in, stock out, a transfer between locations, or a count (adjust: qty is the counted quantity; managers only). It changes stock straight away. Goods from a purchase order go through receive_purchase_order.",
    input: S.obj({
      kind: S.str("What happened", { enum: ["in", "out", "transfer", "adjust"] }), location: S.str("Where (from, for a transfer): name or id. Default: the main location"), to_location: S.str("Where to, for a transfer"), date: S.str("YYYY-MM-DD (default today)"), note: S.str("Why"),
      lines: S.list(S.obj({ item_id: S.str("The item's id"), qty: S.num("Quantity"), serials: S.list({ type: "string" }, "Serial numbers, for items tracked by serial"), batch_no: S.str("Batch number, for items tracked by batch"), expiry: S.str("Batch expiry YYYY-MM-DD") }, ["item_id", "qty"]), "Items", { minItems: 1 }),
    }, ["kind", "lines"]),
    run: async (ctx, a) => {
      const m = await meta(ctx);
      if (a.kind === "transfer" && !str(a.to_location)) throw new ToolError("Say which location it goes to");
      const from = place(m, a.location);
      const r = must(await ctx.call(movesRoute.POST, "/api/inventory/moves", { method: "POST", body: { kind: str(a.kind), date: str(a.date) || undefined, locationId: from.id, toLocationId: str(a.to_location) ? place(m, a.to_location).id : undefined, note: str(a.note) || undefined,
        lines: ((Array.isArray(a.lines) ? a.lines : []) as Row[]).map((l) => ({ itemId: str(l.item_id), qty: num(l.qty), serials: l.serials, batchNo: str(l.batch_no) || undefined, expiry: str(l.expiry) || undefined })) } })) as Row;
      return { recorded: true, number: r.number, location: from.name, items_now_low: r.low };
    },
  },
  {
    name: "reorder_list", title: "What to reorder", app: "inventory", readOnly: true,
    description: "Items that are low or out, what's already on order, a suggested quantity and the usual supplier. Follow with create_purchase_order.",
    input: S.obj({}),
    run: async (ctx) => { const m = await meta(ctx); return cost(m, (must(await ctx.call(reorderRoute.GET, "/api/inventory/reorder")) as { items: Row[] }).items, ["costRate"]); },
  },
  {
    name: "list_suppliers", title: "List suppliers", app: "inventory", readOnly: true,
    description: "Suppliers with contact details and open purchase orders.",
    input: S.obj({ query: S.str("Text to match") }),
    run: async (ctx, a) => (must(await ctx.call(suppliersRoute.GET, "/api/inventory/suppliers", { query: { q: str(a.query) } })) as { suppliers: Row[] }).suppliers.slice(0, 200),
  },
  {
    name: "list_purchase_orders", title: "List purchase orders", app: "inventory", readOnly: true,
    description: "Purchase orders with their lines, how much has arrived, and what's overdue.",
    input: S.obj({ status: S.str("Status (open = not fully received yet)", { enum: ["open", "draft", "pending", "ordered", "partial", "received", "cancelled", "closed"] }), query: S.str("Match the number or supplier"), limit: S.limit(30, 100) }),
    run: async (ctx, a) => {
      const [r, m] = await Promise.all([ctx.call(purchasesRoute.GET, "/api/inventory/purchases", { query: { status: str(a.status), q: str(a.query) } }).then(must) as Promise<{ orders: Row[] }>, meta(ctx)]);
      const t = top(r.orders, a.limit, 30, 100);
      return { total: t.total, orders: t.rows.map((p) => poOut(ctx, m, p)) };
    },
  },
  {
    name: "create_purchase_order", title: "Draft a purchase order", app: "inventory", readOnly: false,
    description: "Create a DRAFT purchase order (nothing is sent to the supplier). Prices default to each item's cost. For inventory managers.",
    input: S.obj({
      supplier: S.str("Supplier name or id"), location: S.str("Where the goods will arrive (name or id). Default: the main location"), expected_date: S.str("When they should arrive, YYYY-MM-DD"), notes: S.str("Notes for the supplier"),
      lines: S.list(S.obj({ item_id: S.str("The item's id"), qty: S.num("Quantity"), rate_rupees: S.num("Price per unit in rupees, before GST"), gst_rate: S.num("GST %") }, ["item_id", "qty"]), "Items", { minItems: 1 }),
    }, ["supplier", "lines"]),
    run: async (ctx, a) => {
      const [m, s] = await Promise.all([meta(ctx), ctx.call(suppliersRoute.GET, "/api/inventory/suppliers").then(must) as Promise<{ suppliers: { id: string; name: string }[] }>]);
      const p = must(await ctx.call(purchasesRoute.POST, "/api/inventory/purchases", { method: "POST", body: { status: "draft", vendorId: byName(s.suppliers, str(a.supplier), "supplier").id, locationId: place(m, a.location).id, expectedDate: str(a.expected_date) || undefined, notes: str(a.notes) || undefined,
        lines: ((Array.isArray(a.lines) ? a.lines : []) as Row[]).map((l) => ({ itemId: str(l.item_id), qty: num(l.qty), rate: l.rate_rupees === undefined ? undefined : paise(l.rate_rupees, "Price"), gstRate: num(l.gst_rate) })) } })) as Row;
      return { created: true, ...poOut(ctx, m, p) };
    },
  },
  {
    name: "receive_purchase_order", title: "Receive a purchase order", app: "inventory", readOnly: false,
    description: "Book goods that arrived on a purchase order into stock. Leave out lines to receive everything still to come. Items tracked by serial or batch need their numbers.",
    input: S.obj({
      order_id: S.str("The purchase order's id"), date: S.str("YYYY-MM-DD (default today)"), location: S.str("Where they were put (default: the order's location)"), note: S.str("Note, e.g. challan number"),
      lines: S.list(S.obj({ line_id: S.str("The order line's id"), qty: S.num("Quantity that arrived"), serials: S.list({ type: "string" }, "Serial numbers"), batch_no: S.str("Batch number"), expiry: S.str("Batch expiry YYYY-MM-DD") }, ["line_id", "qty"]), "What arrived"),
    }, ["order_id"]),
    run: async (ctx, a) => {
      const id = str(a.order_id), m = await meta(ctx);
      const { po } = must(await ctx.call(purchaseRoute.GET, `/api/inventory/purchases/${id}`, { params: { id } })) as { po: Row & { lines: Row[] } };
      const lines = Array.isArray(a.lines) && a.lines.length
        ? (a.lines as Row[]).map((l) => ({ lineId: str(l.line_id), qty: num(l.qty), serials: l.serials, batchNo: str(l.batch_no) || undefined, expiry: str(l.expiry) || undefined }))
        : po.lines.map((l) => ({ lineId: l.id, qty: Number(l.qty) - Number(l.received) })).filter((l) => l.qty > 0);
      const r = must(await ctx.call(receiveRoute.POST, `/api/inventory/purchases/${id}/receive`, { method: "POST", params: { id }, body: { date: str(a.date) || undefined, locationId: str(a.location) ? place(m, a.location).id : po.locationId, note: str(a.note) || undefined, lines } })) as Row;
      return { received: true, order: po.ref, receipt_number: r.number, order_status: r.status };
    },
  },
  {
    name: "find_serial", title: "Find a serial number", app: "inventory", readOnly: true,
    description: "Where a serial-numbered piece is now and its history: bought, moved, sold.",
    input: S.obj({ serial: S.str("The serial number, or part of it") }, ["serial"]),
    run: async (ctx, a) => { const m = await meta(ctx); return cost(m, (must(await ctx.call(serialsRoute.GET, "/api/inventory/serials", { query: { q: str(a.serial) } })) as { serials: Row[] }).serials, ["costRate"]); },
  },
  {
    name: "list_work_orders", title: "Production work orders", app: "inventory", feature: "manufacturing", readOnly: true,
    description: "Manufacturing work orders: what's being made, how many are done, and what's late.",
    input: S.obj({ status: S.str("Status", { enum: ["planned", "in_progress", "done", "cancelled"] }), limit: S.limit(50, 200) }),
    run: async (ctx, a) => {
      const [r, m] = await Promise.all([ctx.call(productionRoute.GET, "/api/inventory/production", { query: { status: str(a.status) } }).then(must) as Promise<{ orders: Row[] }>, meta(ctx)]);
      const t = top(r.orders, a.limit, 50, 200);
      return { total: t.total, orders: t.rows.map((w) => woOut(ctx, m, w)) };
    },
  },
  {
    name: "get_work_order", title: "Get a work order", app: "inventory", feature: "manufacturing", readOnly: true,
    description: "One work order with the materials it still needs and whether they're in stock.",
    input: S.obj({ work_order_id: S.str("The work order's id") }, ["work_order_id"]),
    run: async (ctx, a) => {
      const id = str(a.work_order_id);
      const [r, m] = await Promise.all([ctx.call(workOrderRoute.GET, `/api/inventory/production/${id}`, { params: { id } }).then(must) as Promise<{ wo: Row; needs: Row[] }>, meta(ctx)]);
      return { ...woOut(ctx, m, r.wo), materials: cost(m, r.needs, ["costRate"]) };
    },
  },
];
