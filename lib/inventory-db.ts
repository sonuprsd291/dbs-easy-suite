/**
 * DBS Easy Inventory: items, locations and stock.
 *
 * Items are the same list Invoicing picks from (table InvoiceProduct): Inventory adds stock fields to it, so an item
 * is created once and used everywhere. An item with trackStock = 1 has stock; services and untracked items don't.
 * Stock is kept per location (InvStock) and every change is a row in InvMove (the stock history), written in one
 * transaction with the balance. Quantities are REAL (kg, ltr…); money is paise.
 */
import { createId } from "@paralleldrive/cuid2";
import db, { getDb } from "@/lib/db";
import { cleanUnit } from "@/lib/units";

let ready = false;
function d() {
  const g = getDb();
  if (ready) return g;
  g.exec(`CREATE TABLE IF NOT EXISTS InvoiceProduct (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, hsn TEXT, unit TEXT,
      rate INTEGER NOT NULL DEFAULT 0, gstRate REAL NOT NULL DEFAULT 18, uses INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS InvLocation (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, address TEXT, branchId TEXT, isDefault INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS InvStock (
      itemId TEXT NOT NULL, locationId TEXT NOT NULL, qty REAL NOT NULL DEFAULT 0, PRIMARY KEY (itemId, locationId)
    );
    CREATE TABLE IF NOT EXISTS InvMove (
      id TEXT PRIMARY KEY, groupId TEXT NOT NULL, number INTEGER NOT NULL, date TEXT NOT NULL, kind TEXT NOT NULL,
      itemId TEXT NOT NULL, locationId TEXT NOT NULL, qty REAL NOT NULL, balance REAL NOT NULL, costRate INTEGER NOT NULL DEFAULT 0,
      refType TEXT, refId TEXT, note TEXT, userId TEXT, reversedBy TEXT, createdAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_invmove_item ON InvMove(itemId, createdAt);
    CREATE INDEX IF NOT EXISTS idx_invmove_group ON InvMove(groupId);
    CREATE INDEX IF NOT EXISTS idx_invmove_date ON InvMove(date);
    CREATE TABLE IF NOT EXISTS InvSerial (
      id TEXT PRIMARY KEY, itemId TEXT NOT NULL, serial TEXT NOT NULL COLLATE NOCASE, locationId TEXT, status TEXT NOT NULL DEFAULT 'in',
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, UNIQUE (itemId, serial)
    );
    CREATE INDEX IF NOT EXISTS idx_invserial_serial ON InvSerial(serial);
    CREATE TABLE IF NOT EXISTS InvBatch (
      id TEXT PRIMARY KEY, itemId TEXT NOT NULL, batchNo TEXT NOT NULL COLLATE NOCASE, expiry TEXT, alertedAt TEXT, createdAt TEXT NOT NULL, UNIQUE (itemId, batchNo)
    );
    CREATE TABLE IF NOT EXISTS InvBatchStock (batchId TEXT NOT NULL, locationId TEXT NOT NULL, qty REAL NOT NULL DEFAULT 0, PRIMARY KEY (batchId, locationId));
    CREATE TABLE IF NOT EXISTS InvEvent (id TEXT PRIMARY KEY, kind TEXT NOT NULL, refId TEXT NOT NULL, title TEXT NOT NULL, createdAt TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_invevent ON InvEvent(kind, createdAt);`);
  const mcols = (g.prepare("PRAGMA table_info(InvMove)").all() as { name: string }[]).map((c) => c.name);
  if (!mcols.includes("batchId")) g.exec("ALTER TABLE InvMove ADD COLUMN batchId TEXT");
  if (!mcols.includes("serials")) g.exec("ALTER TABLE InvMove ADD COLUMN serials TEXT");
  const cols = (g.prepare("PRAGMA table_info(InvoiceProduct)").all() as { name: string }[]).map((c) => c.name);
  const add = (c: string, def: string) => { if (!cols.includes(c)) g.exec(`ALTER TABLE InvoiceProduct ADD COLUMN ${c} ${def}`); };
  add("sku", "TEXT"); add("category", "TEXT"); add("barcode", "TEXT");
  add("trackStock", "INTEGER NOT NULL DEFAULT 0"); add("tracking", "TEXT NOT NULL DEFAULT 'none'"); add("supplierId", "TEXT"); add("costRate", "INTEGER NOT NULL DEFAULT 0"); add("reorderLevel", "REAL NOT NULL DEFAULT 0");
  ready = true;
  return g;
}

// ── Locations ────────────────────────────────────────────────────────────────

export type Location = { id: string; name: string; address: string | null; branchId: string | null; isDefault: boolean; active: boolean };
type LocRow = Omit<Location, "isDefault" | "active"> & { isDefault: number; active: number };
const toLoc = (r: LocRow): Location => ({ ...r, isDefault: !!r.isDefault, active: !!r.active });

export const locations = {
  /** Active locations, default first. Makes "Main store" the first time, so there's always somewhere to keep stock. */
  list(all = false): Location[] {
    const rows = d().prepare(`SELECT id, name, address, branchId, isDefault, active FROM InvLocation ${all ? "" : "WHERE active = 1"} ORDER BY active DESC, isDefault DESC, name COLLATE NOCASE`).all() as LocRow[];
    if (!rows.length && !all) { locations.create({ name: "Main store", address: null, branchId: null }); return locations.list(); }
    return rows.map(toLoc);
  },
  get(id: string): Location | null {
    const r = d().prepare("SELECT id, name, address, branchId, isDefault, active FROM InvLocation WHERE id = ?").get(id) as LocRow | undefined;
    return r ? toLoc(r) : null;
  },
  defaultId(): string { return locations.list()[0].id; },
  create(v: { name: string; address: string | null; branchId: string | null }): Location {
    const id = createId();
    const first = !(d().prepare("SELECT 1 FROM InvLocation WHERE active = 1 LIMIT 1").get());
    d().prepare("INSERT INTO InvLocation (id, name, address, branchId, isDefault, createdAt) VALUES (?,?,?,?,?,?)").run(id, v.name, v.address, v.branchId, first ? 1 : 0, new Date().toISOString());
    return locations.get(id)!;
  },
  update(id: string, v: { name: string; address: string | null; branchId: string | null }) {
    d().prepare("UPDATE InvLocation SET name = ?, address = ?, branchId = ? WHERE id = ?").run(v.name, v.address, v.branchId, id);
    return locations.get(id);
  },
  setDefault(id: string) {
    const g = d();
    g.transaction(() => { g.prepare("UPDATE InvLocation SET isDefault = 0").run(); g.prepare("UPDATE InvLocation SET isDefault = 1 WHERE id = ?").run(id); })();
  },
  /** Only an empty location can be closed; its history stays. */
  archive(id: string): string | null {
    const has = d().prepare("SELECT 1 FROM InvStock WHERE locationId = ? AND abs(qty) > 0.0000001 LIMIT 1").get(id);
    if (has) return "Move or adjust the stock out of this location first";
    if ((d().prepare("SELECT count(*) n FROM InvLocation WHERE active = 1").get() as { n: number }).n <= 1) return "Keep at least one location";
    const g = d();
    g.transaction(() => {
      const wasDefault = (g.prepare("SELECT isDefault FROM InvLocation WHERE id = ?").get(id) as { isDefault: number } | undefined)?.isDefault;
      g.prepare("UPDATE InvLocation SET active = 0, isDefault = 0 WHERE id = ?").run(id);
      if (wasDefault) g.prepare("UPDATE InvLocation SET isDefault = 1 WHERE id = (SELECT id FROM InvLocation WHERE active = 1 ORDER BY createdAt LIMIT 1)").run();
    })();
    return null;
  },
};

// ── Items ────────────────────────────────────────────────────────────────────

export type Item = {
  id: string; name: string; description: string | null; sku: string | null; hsn: string | null; unit: string | null; category: string | null; barcode: string | null;
  rate: number; costRate: number; gstRate: number; reorderLevel: number; trackStock: boolean; active: boolean;
  /** Usual supplier (an Accounts vendor), used when reordering */
  supplierId: string | null;
  /** none · serial (every piece has its own number) · batch (lots with an expiry date) */
  tracking: Tracking;
};
export type Tracking = "none" | "serial" | "batch";
export type ItemWithStock = Item & { qty: number; value: number; byLocation: Record<string, number>; low: boolean };
type ItemRow = Omit<Item, "trackStock" | "active"> & { trackStock: number; active: number };
const ICOLS = "id, name, description, sku, hsn, unit, category, barcode, rate, costRate, gstRate, reorderLevel, trackStock, active, supplierId, tracking";
const toItem = (r: ItemRow): Item => ({ ...r, trackStock: !!r.trackStock, active: !!r.active });

/** Stock totals: qty <= reorder level (with a level set) is low; nothing left is out. */
const isLow = (qty: number, level: number) => (level > 0 ? qty <= level + 1e-9 : qty <= 1e-9);

function stockMap(itemIds?: string[]): Map<string, Record<string, number>> {
  const rows = (itemIds && itemIds.length === 1
    ? d().prepare("SELECT itemId, locationId, qty FROM InvStock WHERE itemId = ?").all(itemIds[0])
    : d().prepare("SELECT s.itemId, s.locationId, s.qty FROM InvStock s JOIN InvLocation l ON l.id = s.locationId WHERE l.active = 1").all()) as { itemId: string; locationId: string; qty: number }[];
  const m = new Map<string, Record<string, number>>();
  for (const r of rows) { const o = m.get(r.itemId) ?? {}; o[r.locationId] = round(r.qty); m.set(r.itemId, o); }
  return m;
}
const round = (n: number) => Math.round(n * 1000) / 1000;
const withStock = (it: Item, by: Record<string, number> = {}): ItemWithStock => {
  const qty = round(Object.values(by).reduce((s, n) => s + n, 0));
  return { ...it, qty, value: Math.round(qty * it.costRate), byLocation: by, low: it.trackStock && isLow(qty, it.reorderLevel) };
};

export const items = {
  /** Tracked items with stock (or every active item with `all`). */
  list(opts: { all?: boolean; q?: string } = {}): ItemWithStock[] {
    const t = (opts.q ?? "").trim();
    const where = ["active = 1"];
    const args: string[] = [];
    if (!opts.all) where.push("trackStock = 1");
    if (t) { where.push("(name LIKE ? OR sku LIKE ? OR hsn LIKE ? OR barcode LIKE ? OR category LIKE ?)"); args.push(...Array(5).fill(`%${t}%`)); }
    const rows = d().prepare(`SELECT ${ICOLS} FROM InvoiceProduct WHERE ${where.join(" AND ")} ORDER BY name COLLATE NOCASE LIMIT 5000`).all(...args) as ItemRow[];
    const sm = stockMap();
    return rows.map((r) => withStock(toItem(r), sm.get(r.id)));
  },
  get(id: string): ItemWithStock | null {
    const r = d().prepare(`SELECT ${ICOLS} FROM InvoiceProduct WHERE id = ?`).get(id) as ItemRow | undefined;
    return r ? withStock(toItem(r), stockMap([id]).get(id)) : null;
  },
  /** Billing items not yet tracked here (to start tracking in one go) */
  untrackedCount(): number { return (d().prepare("SELECT count(*) n FROM InvoiceProduct WHERE active = 1 AND trackStock = 0").get() as { n: number }).n; },
  skuTaken(sku: string, exceptId?: string): boolean {
    return !!d().prepare("SELECT 1 FROM InvoiceProduct WHERE active = 1 AND lower(sku) = lower(?) AND id != ?").get(sku, exceptId ?? "");
  },
  create(v: ItemInput): Item {
    const id = createId(), now = new Date().toISOString();
    d().prepare(`INSERT INTO InvoiceProduct (id, name, description, sku, hsn, unit, category, barcode, rate, costRate, gstRate, reorderLevel, trackStock, supplierId, tracking, createdAt, updatedAt)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, v.name, v.description, v.sku, v.hsn, v.unit, v.category, v.barcode, v.rate, v.costRate, v.gstRate, v.reorderLevel, v.trackStock ? 1 : 0, v.supplierId, v.tracking, now, now);
    return items.get(id)!;
  },
  update(id: string, v: ItemInput) {
    d().prepare(`UPDATE InvoiceProduct SET name=?, description=?, sku=?, hsn=?, unit=?, category=?, barcode=?, rate=?, costRate=?, gstRate=?, reorderLevel=?, trackStock=?, supplierId=?, tracking=?, updatedAt=? WHERE id = ?`)
      .run(v.name, v.description, v.sku, v.hsn, v.unit, v.category, v.barcode, v.rate, v.costRate, v.gstRate, v.reorderLevel, v.trackStock ? 1 : 0, v.supplierId, v.tracking, new Date().toISOString(), id);
    return items.get(id);
  },
  track(ids: string[]) {
    const s = d().prepare("UPDATE InvoiceProduct SET trackStock = 1, updatedAt = ? WHERE id = ? AND active = 1");
    const now = new Date().toISOString();
    d().transaction(() => { for (const id of ids) s.run(now, id); })();
  },
  trackAll(): number { return d().prepare("UPDATE InvoiceProduct SET trackStock = 1, updatedAt = ? WHERE active = 1 AND trackStock = 0").run(new Date().toISOString()).changes; },
  /** Hidden from every app (old invoices keep their own copy of each line). Not while there's stock. */
  archive(id: string): string | null {
    const it = items.get(id);
    if (it && Math.abs(it.qty) > 1e-9) return `There are still ${it.qty} ${it.unit ?? ""} in stock. Take them out or adjust to 0 first.`.replace("  ", " ");
    d().prepare("UPDATE InvoiceProduct SET active = 0, updatedAt = ? WHERE id = ?").run(new Date().toISOString(), id);
    return null;
  },
  categories(): string[] {
    return (d().prepare("SELECT DISTINCT category FROM InvoiceProduct WHERE active = 1 AND category IS NOT NULL AND category != '' ORDER BY category COLLATE NOCASE").all() as { category: string }[]).map((r) => r.category);
  },
};

export type ItemInput = Omit<Item, "id" | "active">;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown) => (v === "" || v === null || v === undefined ? 0 : Number(v));

/** Validate an item from a request. Prices in paise. `prev` fills fields that weren't sent. */
export function cleanItem(b: Record<string, unknown>, prev?: Item): { error: string } | { value: ItemInput } {
  const pick = <K extends keyof Item>(k: K) => (b[k] === undefined && prev ? prev[k] : b[k]);
  const name = str(pick("name"), 200);
  if (!name) return { error: "Give the item a name" };
  const rate = Math.round(num(pick("rate"))), costRate = Math.round(num(pick("costRate")));
  if (!Number.isFinite(rate) || rate < 0 || rate > 1e12) return { error: "Selling price must be 0 or more" };
  if (!Number.isFinite(costRate) || costRate < 0 || costRate > 1e12) return { error: "Cost must be 0 or more" };
  const gstRate = pick("gstRate") === undefined ? 18 : num(pick("gstRate"));
  if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) return { error: "GST must be between 0 and 100" };
  const reorderLevel = num(pick("reorderLevel"));
  if (!Number.isFinite(reorderLevel) || reorderLevel < 0 || reorderLevel > 1e9) return { error: "Reorder level must be 0 or more" };
  const sku = str(pick("sku"), 60) || null;
  if (sku && items.skuTaken(sku, prev?.id)) return { error: `Another item already has SKU ${sku}` };
  return { value: {
    name, description: str(pick("description"), 500) || null, sku, hsn: str(pick("hsn"), 20) || null, unit: cleanUnit(str(pick("unit"), 20)),
    category: str(pick("category"), 60) || null, barcode: str(pick("barcode"), 60) || null, rate, costRate, gstRate, reorderLevel,
    trackStock: pick("trackStock") === undefined ? true : !!pick("trackStock"),
    supplierId: typeof pick("supplierId") === "string" && pick("supplierId") ? String(pick("supplierId")).slice(0, 40) : null,
    tracking: (["none", "serial", "batch"] as const).find((t) => t === pick("tracking")) ?? "none",
  } };
}

// ── Stock movements ──────────────────────────────────────────────────────────

export type MoveKind = "opening" | "in" | "out" | "adjust" | "transfer" | "reversal" | "purchase";
export const KIND_LABEL: Record<string, string> = { opening: "Opening stock", in: "Stock in", purchase: "Goods received", out: "Stock out", adjust: "Adjustment", transfer: "Transfer", reversal: "Reversal" };
/**
 * One line of a movement. Serial items: `serials` (qty = how many). Batch items: in → `batchNo` (+ `expiry` for a new batch);
 * out/transfer → `batchId`, or none to take the earliest expiry first; count → `batchId`/`batchNo` with the counted qty of that batch.
 * Serial items in a count: `serials` = the numbers actually found at the location.
 */
export type MoveLine = { itemId: string; qty: number; costRate?: number; serials?: string[]; batchId?: string | null; batchNo?: string | null; expiry?: string | null };
export type MoveInput = { kind: Exclude<MoveKind, "reversal">; date: string; locationId: string; toLocationId?: string | null; note?: string | null; lines: MoveLine[]; refType?: string | null; refId?: string | null };
export type MoveRow = {
  id: string; groupId: string; number: number; date: string; kind: string; itemId: string; itemName: string; unit: string | null; locationId: string; locationName: string;
  qty: number; balance: number; costRate: number; refType: string | null; refId: string | null; note: string | null; userId: string | null; userName: string | null; reversedBy: string | null; createdAt: string;
  batchId: string | null; batchNo: string | null; expiry: string | null; serials: string[];
};

/** Largest quantity one line can move: stops typos like 1e308 turning stock into Infinity */
export const MAX_QTY = 1e9;

export const allowNegative = () => db.settings.get("inventory.allowNegative") === "1";

/** Items that fell to or below their reorder level in this change (were above before) */
export type LowHit = { id: string; name: string; qty: number; level: number; unit: string | null };

const cleanSerials = (xs: unknown): string[] => [...new Set((Array.isArray(xs) ? xs : []).map((x) => String(x ?? "").trim().slice(0, 80)).filter(Boolean))];

// ── Serials and batches ──────────────────────────────────────────────────────

export type Batch = { id: string; itemId: string; batchNo: string; expiry: string | null; byLocation: Record<string, number>; qty: number };

export const tracking = {
  /** Serial numbers of an item (in stock, or every one with `all`) */
  serials(itemId: string, all = false): { serial: string; locationId: string | null; status: "in" | "out" }[] {
    return d().prepare(`SELECT serial, locationId, status FROM InvSerial WHERE itemId = ? ${all ? "" : "AND status = 'in'"} ORDER BY serial`).all(itemId) as { serial: string; locationId: string | null; status: "in" | "out" }[];
  },
  /** Batches of an item with stock per location, earliest expiry first */
  batches(itemId: string, withEmpty = false): Batch[] {
    const bs = d().prepare("SELECT id, itemId, batchNo, expiry FROM InvBatch WHERE itemId = ? ORDER BY expiry IS NULL, expiry, createdAt").all(itemId) as Omit<Batch, "byLocation" | "qty">[];
    const st = d().prepare(`SELECT s.batchId, s.locationId, s.qty FROM InvBatchStock s JOIN InvBatch b ON b.id = s.batchId WHERE b.itemId = ?`).all(itemId) as { batchId: string; locationId: string; qty: number }[];
    return bs.map((b) => {
      const by = Object.fromEntries(st.filter((x) => x.batchId === b.id && Math.abs(x.qty) > 1e-9).map((x) => [x.locationId, round(x.qty)]));
      return { ...b, byLocation: by, qty: round(Object.values(by).reduce((s, n) => s + n, 0)) };
    }).filter((b) => withEmpty || b.qty > 1e-9);
  },
  /** Where a serial number is and everything that happened to it */
  findSerial(q: string) {
    const t = q.trim();
    if (!t) return [];
    const rows = d().prepare(`SELECT s.serial, s.status, s.locationId, s.itemId, p.name itemName, l.name locationName FROM InvSerial s JOIN InvoiceProduct p ON p.id = s.itemId
      LEFT JOIN InvLocation l ON l.id = s.locationId WHERE s.serial LIKE ? ORDER BY s.serial LIMIT 50`).all(`%${t}%`) as { serial: string; status: string; locationId: string | null; itemId: string; itemName: string; locationName: string | null }[];
    return rows.map((r) => ({ ...r, history: listMoves({ itemId: r.itemId, serial: r.serial, limit: 100 }) }));
  },
  /** Batches with stock that expire on or before `until` (already expired included) */
  expiring(until: string) {
    return d().prepare(`SELECT b.id, b.itemId, b.batchNo, b.expiry, b.alertedAt, p.name itemName, p.unit, sum(s.qty) qty FROM InvBatch b JOIN InvBatchStock s ON s.batchId = b.id
      JOIN InvoiceProduct p ON p.id = b.itemId WHERE p.active = 1 AND b.expiry IS NOT NULL AND b.expiry <= ? GROUP BY b.id HAVING sum(s.qty) > 0.0000001 ORDER BY b.expiry`).all(until) as
      { id: string; itemId: string; batchNo: string; expiry: string; alertedAt: string | null; itemName: string; unit: string | null; qty: number }[];
  },
  markAlerted(ids: string[]) { const s = d().prepare("UPDATE InvBatch SET alertedAt = ? WHERE id = ?"); const now = new Date().toISOString(); for (const id of ids) s.run(now, id); },
  usedBy(): { serial: number; batch: number } {
    const r = d().prepare("SELECT sum(tracking = 'serial') s, sum(tracking = 'batch') b FROM InvoiceProduct WHERE active = 1 AND trackStock = 1").get() as { s: number | null; b: number | null };
    return { serial: r.s ?? 0, batch: r.b ?? 0 };
  },
};

function batchFor(it: Item, ln: MoveLine, create: boolean): string {
  const g = d();
  if (ln.batchId) {
    const b = g.prepare("SELECT id FROM InvBatch WHERE id = ? AND itemId = ?").get(ln.batchId, it.id) as { id: string } | undefined;
    if (!b) throw new Error(`Unknown batch for ${it.name}`);
    return b.id;
  }
  const no = String(ln.batchNo ?? "").trim().slice(0, 60);
  if (!no) throw new Error(`Enter the batch number for ${it.name}`);
  const ex = ln.expiry && /^\d{4}-\d{2}-\d{2}$/.test(ln.expiry) ? ln.expiry : null;
  const cur = g.prepare("SELECT id, expiry FROM InvBatch WHERE itemId = ? AND batchNo = ?").get(it.id, no) as { id: string; expiry: string | null } | undefined;
  if (cur) { if (ex && !cur.expiry) g.prepare("UPDATE InvBatch SET expiry = ? WHERE id = ?").run(ex, cur.id); return cur.id; }
  if (!create) throw new Error(`${it.name} has no batch ${no}`);
  const id = createId();
  g.prepare("INSERT INTO InvBatch (id, itemId, batchNo, expiry, createdAt) VALUES (?,?,?,?,?)").run(id, it.id, no, ex, new Date().toISOString());
  return id;
}

/**
 * Record one movement (many lines) atomically.
 * in/opening/purchase: +qty · out: −qty · adjust: qty is the counted quantity, the difference is booked · transfer: −qty here, +qty at toLocationId.
 */
export function recordMove(v: MoveInput, userId: string | null, opts: { force?: boolean } = {}): { groupId: string; number: number; low: LowHit[] } | { error: string } {
  const g = d();
  const loc = locations.get(v.locationId);
  if (!loc?.active) return { error: "Pick a location" };
  const to = v.kind === "transfer" ? locations.get(v.toLocationId ?? "") : null;
  if (v.kind === "transfer" && (!to?.active || to.id === loc.id)) return { error: "Pick a different location to move the stock to" };
  if (!v.lines.length) return { error: "Add at least one item" };
  try {
    return g.transaction(() => {
      const groupId = createId();
      const number = ((g.prepare("SELECT max(number) n FROM InvMove").get() as { n: number | null }).n ?? 0) + 1;
      const ctx = newCtx(groupId, number, v.date, v.refType ?? null, v.refId ?? null, v.note ?? null, userId, !!opts.force);
      const now = ctx.now;
      const into = v.kind === "in" || v.kind === "opening" || v.kind === "purchase";
      let booked = 0;
      for (const ln of v.lines) {
        const it = items.get(ln.itemId);
        if (!it?.active) throw new Error("One of the items no longer exists");
        if (!it.trackStock) throw new Error(`${it.name} isn't tracked in stock`);
        const serials = it.tracking === "serial" ? cleanSerials(ln.serials) : [];
        if (it.tracking === "serial") {
          if (v.kind !== "adjust" && !serials.length) throw new Error(`Enter the serial numbers for ${it.name}`);
        } else if (!Number.isFinite(ln.qty) || ln.qty < 0 || (v.kind !== "adjust" && ln.qty === 0)) throw new Error(`Enter a quantity for ${it.name}`);
        if (ln.qty > MAX_QTY || (serials.length > MAX_QTY)) throw new Error(`The quantity for ${it.name} is too large`);
        if (ln.costRate !== undefined && (!Number.isFinite(ln.costRate) || ln.costRate > 1e12)) throw new Error(`Check the cost for ${it.name}`);
        // Stock in at a new cost: the item's cost becomes the latest purchase cost
        if (into && ln.costRate !== undefined && ln.costRate >= 0 && ln.costRate !== it.costRate) {
          g.prepare("UPDATE InvoiceProduct SET costRate = ?, updatedAt = ? WHERE id = ?").run(Math.round(ln.costRate), now, it.id);
          it.costRate = Math.round(ln.costRate);
        }
        if (it.tracking === "serial") {
          if (into) ctx.book(it, loc.id, serials.length, v.kind, { serials });
          else if (v.kind === "out") ctx.book(it, loc.id, -serials.length, "out", { serials });
          else if (v.kind === "transfer") { ctx.book(it, loc.id, -serials.length, "transfer", { serials }); ctx.book(it, to!.id, serials.length, "transfer", { serials }); }
          else {
            // Count: what was found vs what the books say is here
            const here = tracking.serials(it.id).filter((x) => x.locationId === loc.id).map((x) => x.serial.toLowerCase());
            const found = serials.map((x) => x.toLowerCase());
            const missing = tracking.serials(it.id).filter((x) => x.locationId === loc.id && !found.includes(x.serial.toLowerCase())).map((x) => x.serial);
            const extra = serials.filter((x) => !here.includes(x.toLowerCase()));
            if (!missing.length && !extra.length) continue;
            if (missing.length) ctx.book(it, loc.id, -missing.length, "adjust", { serials: missing });
            if (extra.length) ctx.book(it, loc.id, extra.length, "adjust", { serials: extra });
          }
        } else if (it.tracking === "batch") {
          if (into) ctx.book(it, loc.id, ln.qty, v.kind, { batchId: batchFor(it, ln, true) });
          else if (v.kind === "adjust") {
            const bid = batchFor(it, ln, true);
            const cur = ctx.batchQty(bid, loc.id);
            const delta = round(ln.qty - cur);
            if (Math.abs(delta) < 1e-9) continue;
            ctx.book(it, loc.id, delta, "adjust", { batchId: bid });
          } else {
            // Out or transfer: the batch chosen, else earliest expiry first
            const parts: { batchId: string; qty: number }[] = [];
            if (ln.batchId || ln.batchNo) parts.push({ batchId: batchFor(it, ln, false), qty: ln.qty });
            else {
              let left = ln.qty;
              for (const b of tracking.batches(it.id)) {
                const have = b.byLocation[loc.id] ?? 0;
                if (have <= 0 || left <= 1e-9) continue;
                const take = Math.min(have, left);
                parts.push({ batchId: b.id, qty: round(take) }); left = round(left - take);
              }
              if (left > 1e-9) throw new Error(`Only ${round(ln.qty - left)} ${it.unit ?? ""} of ${it.name} at ${loc.name}`.replace("  ", " "));
            }
            for (const p of parts) {
              ctx.book(it, loc.id, -p.qty, v.kind, { batchId: p.batchId });
              if (v.kind === "transfer") ctx.book(it, to!.id, p.qty, "transfer", { batchId: p.batchId });
            }
          }
        } else if (into) ctx.book(it, loc.id, ln.qty, v.kind);
        else if (v.kind === "out") ctx.book(it, loc.id, -ln.qty, "out");
        else if (v.kind === "adjust") {
          const delta = round(ln.qty - (it.byLocation[loc.id] ?? 0));
          if (Math.abs(delta) < 1e-9) continue;
          ctx.book(it, loc.id, delta, "adjust");
        } else { ctx.book(it, loc.id, -ln.qty, "transfer"); ctx.book(it, to!.id, ln.qty, "transfer"); }
        booked++;
      }
      if (!booked) throw new Error("Nothing changed: the counts match what's in stock");
      return { groupId, number, low: ctx.lowHits() };
    })();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't save" };
  }
}

/** The bookkeeping shared by a movement and its undo: balances, batch stock, serial status, the history row. */
function newCtx(groupId: string, number: number, date: string, refType: string | null, refId: string | null, note: string | null, userId: string | null, force = false) {
  const g = d();
  const neg = allowNegative() || force;
  const now = new Date().toISOString();
  const ins = g.prepare(`INSERT INTO InvMove (id, groupId, number, date, kind, itemId, locationId, qty, balance, costRate, refType, refId, note, userId, createdAt, batchId, serials) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const before = new Map<string, { it: Item; qty: number }>();
  const batchQty = (batchId: string, locId: string) => (g.prepare("SELECT qty FROM InvBatchStock WHERE batchId = ? AND locationId = ?").get(batchId, locId) as { qty: number } | undefined)?.qty ?? 0;
  const book = (it: Item, locId: string, delta: number, kind: string, x: { batchId?: string; serials?: string[]; costRate?: number } = {}, rowNote: string | null = note) => {
    if (!before.has(it.id)) before.set(it.id, { it, qty: items.get(it.id)!.qty });
    const l = locations.get(locId)!;
    const cur = (g.prepare("SELECT qty FROM InvStock WHERE itemId = ? AND locationId = ?").get(it.id, locId) as { qty: number } | undefined)?.qty ?? 0;
    const bal = round(cur + delta);
    if (bal < -1e-9 && delta < 0 && !neg && it.tracking === "none") throw new Error(`Only ${round(cur)} ${it.unit ?? ""} of ${it.name} at ${l.name}`.replace("  ", " "));
    if (x.batchId) {
      const bq = batchQty(x.batchId, locId), nb = round(bq + delta);
      if (nb < -1e-9) {
        const no = (g.prepare("SELECT batchNo FROM InvBatch WHERE id = ?").get(x.batchId) as { batchNo: string }).batchNo;
        throw new Error(`Only ${round(bq)} ${it.unit ?? ""} of ${it.name} batch ${no} at ${l.name}`.replace("  ", " "));
      }
      g.prepare("INSERT INTO InvBatchStock (batchId, locationId, qty) VALUES (?,?,?) ON CONFLICT(batchId, locationId) DO UPDATE SET qty = excluded.qty").run(x.batchId, locId, nb);
    }
    if (x.serials?.length) {
      for (const sn of x.serials) {
        const row = g.prepare("SELECT id, status, locationId FROM InvSerial WHERE itemId = ? AND serial = ?").get(it.id, sn) as { id: string; status: string; locationId: string | null } | undefined;
        if (delta > 0) {
          if (row?.status === "in") throw new Error(`Serial ${sn} of ${it.name} is already in stock${row.locationId ? ` at ${locations.get(row.locationId)?.name}` : ""}`);
          if (row) g.prepare("UPDATE InvSerial SET status = 'in', locationId = ?, updatedAt = ? WHERE id = ?").run(locId, now, row.id);
          else g.prepare("INSERT INTO InvSerial (id, itemId, serial, locationId, status, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?)").run(createId(), it.id, sn, locId, "in", now, now);
        } else {
          if (!row || row.status !== "in" || row.locationId !== locId) throw new Error(`Serial ${sn} of ${it.name} isn't in stock at ${l.name}`);
          g.prepare("UPDATE InvSerial SET status = 'out', updatedAt = ? WHERE id = ?").run(now, row.id);
        }
      }
    }
    g.prepare("INSERT INTO InvStock (itemId, locationId, qty) VALUES (?,?,?) ON CONFLICT(itemId, locationId) DO UPDATE SET qty = excluded.qty").run(it.id, locId, bal);
    ins.run(createId(), groupId, number, date, kind, it.id, locId, round(delta), bal, x.costRate ?? it.costRate, refType, refId, rowNote, userId, now, x.batchId ?? null, x.serials?.length ? JSON.stringify(x.serials) : null);
  };
  const lowHits = () => {
    const low: LowHit[] = [];
    for (const { it, qty } of before.values()) {
      const after = items.get(it.id)!;
      if (!isLow(qty, it.reorderLevel) && isLow(after.qty, it.reorderLevel)) low.push({ id: it.id, name: it.name, qty: after.qty, level: it.reorderLevel, unit: it.unit });
    }
    return low;
  };
  return { book, batchQty, lowHits, now };
}

/** Undo a movement by booking the opposite of each line (the history keeps both). */
export function reverseMove(groupId: string, userId: string | null, opts: { allowRef?: boolean } = {}): { groupId: string; number: number; low: LowHit[] } | { error: string } {
  const g = d();
  const rows = g.prepare("SELECT * FROM InvMove WHERE groupId = ?").all(groupId) as (Omit<MoveRow, "serials"> & { serials: string | null })[];
  if (!rows.length) return { error: "Not found" };
  if (rows[0].kind === "reversal") return { error: "This is already a reversal" };
  if (rows[0].reversedBy) return { error: "Already reversed" };
  if (rows[0].refType && !opts.allowRef) return { error: "This came from another document: change it there" };
  try {
    return g.transaction(() => {
      const gid = createId();
      const number = ((g.prepare("SELECT max(number) n FROM InvMove").get() as { n: number | null }).n ?? 0) + 1;
      const ctx = newCtx(gid, number, new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10), null, null, null, userId);
      // Take back what came in first, so a transferred serial leaves its new place before it returns to the old one
      for (const r of [...rows].sort((a, b) => b.qty - a.qty)) {
        const it = items.get(r.itemId);
        if (!it) continue;
        ctx.book(it, r.locationId, round(-r.qty), "reversal", { batchId: r.batchId ?? undefined, serials: r.serials ? JSON.parse(r.serials) : undefined, costRate: r.costRate }, `Undo of #${r.number}`);
      }
      g.prepare("UPDATE InvMove SET reversedBy = ? WHERE groupId = ?").run(gid, groupId);
      return { groupId: gid, number, low: ctx.lowHits() };
    })();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't undo" };
  }
}

const MOVE_SELECT = `SELECT m.*, p.name itemName, p.unit unit, l.name locationName, u.name userName, b.batchNo batchNo, b.expiry expiry
  FROM InvMove m JOIN InvoiceProduct p ON p.id = m.itemId JOIN InvLocation l ON l.id = m.locationId LEFT JOIN User u ON u.id = m.userId LEFT JOIN InvBatch b ON b.id = m.batchId`;

export function listMoves(f: { itemId?: string; locationId?: string; kind?: string; from?: string; to?: string; groupId?: string; refType?: string; refId?: string; serial?: string; limit?: number } = {}): MoveRow[] {
  const where: string[] = [], args: (string | number)[] = [];
  if (f.itemId) { where.push("m.itemId = ?"); args.push(f.itemId); }
  if (f.locationId) { where.push("m.locationId = ?"); args.push(f.locationId); }
  if (f.kind) { where.push("m.kind = ?"); args.push(f.kind); }
  if (f.from) { where.push("m.date >= ?"); args.push(f.from); }
  if (f.to) { where.push("m.date <= ?"); args.push(f.to); }
  if (f.groupId) { where.push("m.groupId = ?"); args.push(f.groupId); }
  if (f.refType) { where.push("m.refType = ?"); args.push(f.refType); }
  if (f.refId) { where.push("m.refId = ?"); args.push(f.refId); }
  if (f.serial) { where.push("lower(m.serials) LIKE ?"); args.push(`%${JSON.stringify(f.serial.toLowerCase()).slice(0, -1)}"%`); }
  args.push(Math.min(f.limit ?? 500, 5000));
  return (d().prepare(`${MOVE_SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY m.createdAt DESC, m.number DESC, m.qty ASC LIMIT ?`).all(...args) as (Omit<MoveRow, "serials"> & { serials: string | null })[])
    .map((r) => ({ ...r, serials: r.serials ? (JSON.parse(r.serials) as string[]) : [] }));
}

export const expiryDays = () => { const n = Number(db.settings.get("inventory.expiryDays")); return Number.isFinite(n) && n >= 0 && n <= 365 && db.settings.get("inventory.expiryDays") ? n : 30; };
const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
export const expiryCutoff = () => new Date(Date.parse(istToday()) + expiryDays() * 864e5).toISOString().slice(0, 10);

/** Numbers for the Inventory overview */
export function overview() {
  const list = items.list();
  const locs = locations.list();
  const value = list.reduce((s, i) => s + Math.max(0, i.value), 0);
  const low = list.filter((i) => i.low).sort((a, b) => a.qty - a.reorderLevel - (b.qty - b.reorderLevel));
  const byLocation = locs.map((l) => ({ id: l.id, name: l.name, value: list.reduce((s, i) => s + Math.max(0, Math.round((i.byLocation[l.id] ?? 0) * i.costRate)), 0), items: list.filter((i) => (i.byLocation[l.id] ?? 0) > 0).length }));
  const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const flow = d().prepare(`SELECT kind, sum(CASE WHEN qty > 0 THEN qty * costRate ELSE 0 END) inV, sum(CASE WHEN qty < 0 THEN -qty * costRate ELSE 0 END) outV FROM InvMove WHERE date >= ? GROUP BY kind`).all(since) as { kind: string; inV: number; outV: number }[];
  const sum = (k: string[], f: "inV" | "outV"): number => Math.round(flow.filter((x) => k.includes(x.kind)).reduce((s, x) => s + (x[f] ?? 0), 0));
  return {
    tracked: list.length, value, outOfStock: list.filter((i) => i.qty <= 1e-9).length, lowCount: low.length,
    low: low.slice(0, 12).map((i) => ({ id: i.id, name: i.name, sku: i.sku, qty: i.qty, reorderLevel: i.reorderLevel, unit: i.unit })),
    locations: byLocation, untracked: items.untrackedCount(),
    month: { inValue: sum(["in", "opening", "purchase"], "inV"), outValue: sum(["out"], "outV"), adjustValue: sum(["adjust"], "inV") - sum(["adjust"], "outV") },
    recent: listMoves({ limit: 40 }),
    expiring: tracking.expiring(expiryCutoff()).map(({ alertedAt, ...b }) => ({ ...b, qty: round(b.qty), expired: b.expiry < istToday() })), // eslint-disable-line @typescript-eslint/no-unused-vars
    uses: tracking.usedBy(),
  };
}

/** Something automations can react to (Settings → Automations): low, received, wo_done */
export function emitInvEvent(kind: "low" | "received" | "wo_done", refId: string, title: string) {
  try { d().prepare("INSERT INTO InvEvent (id, kind, refId, title, createdAt) VALUES (?,?,?,?,?)").run(createId(), kind, refId, title, new Date().toISOString()); } catch (e) { console.warn("[inventory] event", e); }
}
