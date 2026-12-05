/**
 * Private Label Plant pack (for contract bottling and packing plants), on top of DBS Easy Inventory.
 *
 * Inventory already keeps the stock ledger; this pack adds the plant's own records and rules:
 *  - Masters: brands (owned by a client party), bottle sizes, cap types, pack formats (bottles per box + the box SKU),
 *    material SKUs (one Inventory item per physical material: sleeve per brand + size, cap per cap type, box per pack)
 *    and products (finished goods: brand + size + cap + pack format, stocked in boxes, batch-tracked).
 *  - Sales orders with a material check against free stock (stock minus what other open orders still need).
 *  - Goods receipts (GRN) with supplier invoice no. (no duplicates), rejected quantity and lot no.
 *  - Production runs: loose bottles carried forward, whole boxes, wastage per material, auto batch no., approval
 *    before stock moves, then locked (fix with a reversal).
 *  - Dispatch: FIFO batches, never more than finished stock, auto challan no., optional invoice draft.
 * Plants are Inventory locations.
 */
import { createId } from "@paralleldrive/cuid2";
import db, { getDb } from "@/lib/db";
import { items, locations, recordMove, reverseMove, tracking, type LowHit } from "@/lib/inventory-db";
import { purchases } from "@/lib/inventory-purchase";
import { DEFAULT_TERMS, PRESETS, TERM_KEYS, type Terms } from "./terms";

export const r3 = (n: number) => Math.round(n * 1000) / 1000;
export const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const now = () => new Date().toISOString();

let ready = false;
export function bd() {
  const g = getDb();
  if (ready) return g;
  g.exec(`
    CREATE TABLE IF NOT EXISTS BtlBrand (id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, party TEXT, contactId TEXT, kind TEXT NOT NULL DEFAULT 'client', active INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS BtlMaterial (itemId TEXT PRIMARY KEY, kind TEXT NOT NULL, brandId TEXT, sizeMl INTEGER, capType TEXT, clientSupplied INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS BtlPack (id TEXT PRIMARY KEY, name TEXT NOT NULL, perBox INTEGER NOT NULL, boxItemId TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS BtlProduct (id TEXT PRIMARY KEY, itemId TEXT NOT NULL UNIQUE, brandId TEXT NOT NULL, sizeMl INTEGER NOT NULL, sleeveItemId TEXT, capItemId TEXT, packId TEXT NOT NULL,
      mrp INTEGER NOT NULL DEFAULT 0, wastePct REAL, active INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS BtlPlant (locationId TEXT PRIMARY KEY, code TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS BtlUserPlant (userId TEXT NOT NULL, locationId TEXT NOT NULL, PRIMARY KEY (userId, locationId));
    CREATE TABLE IF NOT EXISTS BtlOrder (id TEXT PRIMARY KEY, number INTEGER NOT NULL, date TEXT NOT NULL, locationId TEXT NOT NULL, party TEXT NOT NULL, contactId TEXT,
      productId TEXT NOT NULL, bottles INTEGER NOT NULL, rate INTEGER NOT NULL DEFAULT 0, deliverTo TEXT, materialBy TEXT, requiredDate TEXT, status TEXT NOT NULL DEFAULT 'draft',
      notes TEXT, createdBy TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS BtlRun (id TEXT PRIMARY KEY, number INTEGER NOT NULL, date TEXT NOT NULL, shift TEXT, locationId TEXT NOT NULL, orderId TEXT, productId TEXT NOT NULL,
      filled INTEGER NOT NULL, loosePrev INTEGER NOT NULL DEFAULT 0, rejected INTEGER NOT NULL DEFAULT 0, test INTEGER NOT NULL DEFAULT 0, boxes INTEGER NOT NULL, looseLeft INTEGER NOT NULL,
      sleeveWaste INTEGER NOT NULL DEFAULT 0, capWaste INTEGER NOT NULL DEFAULT 0, boxWaste INTEGER NOT NULL DEFAULT 0, batchNo TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
      groupId TEXT, reversalGroupId TEXT, notes TEXT, createdBy TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, approvedBy TEXT, approvedAt TEXT);
    CREATE INDEX IF NOT EXISTS idx_btlrun_prod ON BtlRun(productId, locationId, date);
    CREATE TABLE IF NOT EXISTS BtlDispatch (id TEXT PRIMARY KEY, number INTEGER NOT NULL, challan TEXT NOT NULL, date TEXT NOT NULL, locationId TEXT NOT NULL, orderId TEXT, productId TEXT NOT NULL,
      boxes INTEGER NOT NULL, damaged INTEGER NOT NULL DEFAULT 0, vehicle TEXT, driver TEXT, deliverTo TEXT, invoiceNo TEXT, invoiceId TEXT, groupId TEXT, status TEXT NOT NULL DEFAULT 'done',
      reversalGroupId TEXT, createdBy TEXT, createdAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS BtlGrn (id TEXT PRIMARY KEY, number INTEGER NOT NULL, date TEXT NOT NULL, locationId TEXT NOT NULL, vendorId TEXT NOT NULL, vendorName TEXT NOT NULL, invoiceNo TEXT NOT NULL,
      poId TEXT, lines TEXT NOT NULL, groupId TEXT, photoId TEXT, status TEXT NOT NULL DEFAULT 'done', reversalGroupId TEXT, createdBy TEXT, createdAt TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_btlgrn_inv ON BtlGrn(vendorId, invoiceNo COLLATE NOCASE) WHERE status = 'done';
    CREATE TABLE IF NOT EXISTS BtlRecipe (productId TEXT NOT NULL, itemId TEXT NOT NULL, qty REAL NOT NULL, per TEXT NOT NULL DEFAULT 'unit', PRIMARY KEY (productId, itemId));`);
  const cols = new Set((g.prepare("PRAGMA table_info(BtlRun)").all() as { name: string }[]).map((c) => c.name));
  for (const [c, t] of [["extraWaste", "TEXT"], ["qc", "TEXT"], ["qcBy", "TEXT"], ["qcAt", "TEXT"], ["qcNote", "TEXT"]]) if (!cols.has(c)) g.exec(`ALTER TABLE BtlRun ADD COLUMN ${c} ${t}`);
  ready = true;
  return g;
}

// ── Settings ─────────────────────────────────────────────────────────────────

const json = <T>(k: string, d: T): T => { try { const v = db.settings.get(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
const num = (k: string, d: number) => { const v = Number(db.settings.get(k)); return db.settings.get(k) && Number.isFinite(v) ? v : d; };
export function plantSettings() {
  const preset = PRESETS.find((p) => p.id === db.settings.get("bottling.preset")) ?? PRESETS[0];
  const own = json<Partial<Terms>>("bottling.terms", {});
  const terms = Object.fromEntries(TERM_KEYS.map((k) => [k, (typeof own[k] === "string" && own[k]!.trim()) || preset.terms[k] || DEFAULT_TERMS[k]])) as Terms;
  return {
    preset: preset.id, terms,
    qc: db.settings.get("bottling.qc") === "1",
    sizes: json<number[]>("bottling.sizes", preset.sizes),
    capTypes: json<string[]>("bottling.capTypes", preset.capTypes),
    wasteAlertPct: num("bottling.wasteAlertPct", 3),
    wasteAllowPct: num("bottling.wasteAllowPct", 2),
    backdateDays: num("bottling.backdateDays", 2),
    editHours: num("bottling.editHours", 24),
    batchPrefix: db.settings.get("bottling.batchPrefix") || "B",
    lots: db.settings.get("bottling.lots") === "1",
    /** Simple mode (the production-sheet way): masters are made on first use; advanced options hidden */
    simple: db.settings.get("bottling.simple") !== "0",
    perBox: ((n) => (Number.isInteger(n) && n > 0 && n <= 1000 ? n : 24))(Number(db.settings.get("bottling.perBox"))),
    /** Box sizes the plant packs (first = the usual one), e.g. 24 and 12 */
    perBoxes: ((l) => (l.length ? l : [((n) => (Number.isInteger(n) && n > 0 && n <= 1000 ? n : 24))(Number(db.settings.get("bottling.perBox")))]))(json<number[]>("bottling.perBoxes", [])),
    /** A plant's own rules, where they differ from the ones above (blank = same as all plants) */
    plantRules: json<Record<string, PlantRule>>("bottling.plantRules", {}),
  };
}
export type PlantSettings = ReturnType<typeof plantSettings>;
export type PlantRule = { sizes?: number[]; capTypes?: string[]; perBoxes?: number[]; wasteAlertPct?: number };
/** The rules one plant works to: its own where set, else the all-plants ones */
export function rulesFor(locationId: string | null | undefined, s = plantSettings()) {
  const o = (locationId && s.plantRules[locationId]) || {};
  const perBoxes = o.perBoxes?.length ? o.perBoxes : s.perBoxes;
  return { sizes: o.sizes?.length ? o.sizes : s.sizes, capTypes: o.capTypes?.length ? o.capTypes : s.capTypes, perBoxes, perBox: perBoxes[0], wasteAlertPct: o.wasteAlertPct ?? s.wasteAlertPct };
}

// ── Masters ──────────────────────────────────────────────────────────────────

export type Brand = { id: string; name: string; party: string | null; contactId: string | null; kind: "client" | "own" | "event" | "generic"; active: boolean };
export type Material = { itemId: string; kind: "sleeve" | "cap" | "box" | "other"; brandId: string | null; sizeMl: number | null; capType: string | null; clientSupplied: boolean; name: string; unit: string | null };
export type Pack = { id: string; name: string; perBox: number; boxItemId: string; boxName: string };
export type RecipeLine = { itemId: string; qty: number; per: "unit" | "pack" };
export type Product = { id: string; itemId: string; name: string; brandId: string; brandName: string; sizeMl: number; sleeveItemId: string | null; capItemId: string | null; packId: string; perBox: number; boxItemId: string; mrp: number; wastePct: number | null; extras: RecipeLine[] };

export const brands = {
  list(all = false): Brand[] { return (bd().prepare(`SELECT * FROM BtlBrand ${all ? "" : "WHERE active = 1"} ORDER BY name COLLATE NOCASE`).all() as (Omit<Brand, "active"> & { active: number })[]).map((b) => ({ ...b, active: !!b.active })); },
  get(id: string): Brand | null { const b = bd().prepare("SELECT * FROM BtlBrand WHERE id = ?").get(id) as (Omit<Brand, "active"> & { active: number }) | undefined; return b ? { ...b, active: !!b.active } : null; },
  save(v: { id?: string; name: string; party: string | null; kind: string; active?: boolean }): Brand | string {
    const name = v.name.trim().slice(0, 80);
    if (!name) return "Give the brand a name";
    const other = bd().prepare("SELECT id FROM BtlBrand WHERE name = ?").get(name) as { id: string } | undefined;
    if (other && other.id !== v.id) return `There's already a brand called ${name}`;
    const kind = ["client", "own", "event", "generic"].includes(v.kind) ? v.kind : "client";
    if (v.id) bd().prepare("UPDATE BtlBrand SET name = ?, party = ?, kind = ?, active = ? WHERE id = ?").run(name, v.party, kind, v.active === false ? 0 : 1, v.id);
    else { v.id = createId(); bd().prepare("INSERT INTO BtlBrand (id, name, party, kind, createdAt) VALUES (?,?,?,?,?)").run(v.id, name, v.party, kind, now()); }
    return brands.get(v.id!)!;
  },
};

export const materials = {
  list(): Material[] {
    const rows = bd().prepare("SELECT * FROM BtlMaterial").all() as (Omit<Material, "clientSupplied" | "name" | "unit"> & { clientSupplied: number })[];
    return rows.map((m) => { const it = items.get(m.itemId); return it?.active ? { ...m, clientSupplied: !!m.clientSupplied, name: it.name, unit: it.unit } : null; }).filter(Boolean) as Material[];
  },
  get(itemId: string): Material | null { return materials.list().find((m) => m.itemId === itemId) ?? null; },
  /** One material SKU: makes the Inventory item (named from its parts) and records what it is */
  create(v: { kind: Material["kind"]; brandId?: string | null; sizeMl?: number | null; capType?: string | null; name?: string; clientSupplied?: boolean; reorderLevel?: number; costRate?: number; unit?: string | null }): Material | string {
    const brand = v.brandId ? brands.get(v.brandId) : null;
    const t = plantSettings().terms;
    if (v.kind === "sleeve" && (!brand || !v.sizeMl)) return `A ${t.sleeve.toLowerCase()} needs its brand and size`;
    if (v.kind === "cap" && !v.capType) return `A ${t.cap.toLowerCase()} needs its ${t.capType.toLowerCase()}`;
    if (v.clientSupplied && !brand?.party) return "Client-supplied material needs the client's brand (with its party)";
    const label = { sleeve: t.sleeve, cap: t.cap, box: t.box, other: "Material" }[v.kind];
    const name = (v.name?.trim() || [label, v.kind === "cap" ? v.capType : brand?.name, v.kind === "cap" && v.clientSupplied ? brand?.name : null, v.sizeMl ? `${v.sizeMl} ${t.sizeUnit}` : null].filter(Boolean).join(" – ")).slice(0, 200);
    if (items.list({ all: true }).some((i) => i.name.toLowerCase() === name.toLowerCase())) {
      const ex = items.list({ all: true }).find((i) => i.name.toLowerCase() === name.toLowerCase())!;
      if (materials.get(ex.id)) return `${name} already exists`;
    }
    const it = items.create({ name, description: null, sku: null, hsn: null, unit: v.unit?.trim().slice(0, 12) || (v.kind === "box" ? "nos" : "pcs"), category: v.kind === "other" ? "Materials" : label + "s", barcode: null, rate: 0, costRate: v.clientSupplied ? 0 : v.costRate ?? 0, gstRate: 18,
      reorderLevel: v.clientSupplied ? 0 : v.reorderLevel ?? 0, trackStock: true, supplierId: null, tracking: plantSettings().lots ? "batch" : "none" });
    bd().prepare("INSERT INTO BtlMaterial (itemId, kind, brandId, sizeMl, capType, clientSupplied) VALUES (?,?,?,?,?,?)").run(it.id, v.kind, brand?.id ?? null, v.sizeMl ?? null, v.capType ?? null, v.clientSupplied ? 1 : 0);
    return materials.get(it.id)!;
  },
};

/** Who owns a client-supplied material: its brand's party */
export const materialOwner = (m: Pick<Material, "brandId" | "clientSupplied">) => (m.clientSupplied && m.brandId ? brands.get(m.brandId)?.party?.trim() || null : null);
export const sameParty = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
/** Clients (parties) known from brands and orders */
export function clientParties(): string[] {
  const all = [...brands.list(true).map((b) => b.party), ...(bd().prepare("SELECT DISTINCT party FROM BtlOrder").all() as { party: string }[]).map((r) => r.party)].filter((x): x is string => !!x?.trim()).map((x) => x.trim());
  const seen = new Map<string, string>();
  for (const x of all) if (!seen.has(x.toLowerCase())) seen.set(x.toLowerCase(), x);
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

export const packs = {
  list(): Pack[] {
    return (bd().prepare("SELECT * FROM BtlPack WHERE active = 1 ORDER BY perBox, name").all() as Omit<Pack, "boxName">[]).map((p) => ({ ...p, boxName: items.get(p.boxItemId)?.name ?? "" }));
  },
  get(id: string): Pack | null {
    const p = bd().prepare("SELECT * FROM BtlPack WHERE id = ? AND active = 1").get(id) as Omit<Pack, "boxName"> | undefined;
    return p ? { ...p, boxName: items.get(p.boxItemId)?.name ?? "" } : null;
  },
  create(v: { name: string; perBox: number; boxItemId?: string | null; boxName?: string }): Pack | string {
    if (!Number.isInteger(v.perBox) || v.perBox < 1 || v.perBox > 1000) return "Bottles per box must be a whole number";
    let boxId = v.boxItemId ?? null;
    if (!boxId) { const m = materials.create({ kind: "box", name: v.boxName || `${plantSettings().terms.box} – ${v.name}` }); if (typeof m === "string") return m; boxId = m.itemId; }
    if (!materials.get(boxId) || materials.get(boxId)!.kind !== "box") return "Choose the box material for this pack";
    const id = createId();
    bd().prepare("INSERT INTO BtlPack (id, name, perBox, boxItemId, createdAt) VALUES (?,?,?,?,?)").run(id, v.name.trim().slice(0, 80) || `${v.perBox} ${plantSettings().terms.units} / ${plantSettings().terms.pack}`, v.perBox, boxId, now());
    return packs.get(id)!;
  },
};

type ProductRow = Omit<Product, "name" | "brandName" | "perBox" | "boxItemId" | "extras">;
const shapeProduct = (p: ProductRow, pk: Pack | undefined, extras: RecipeLine[]): Product =>
  ({ ...p, name: items.get(p.itemId)?.name ?? "", brandName: brands.get(p.brandId)?.name ?? "", perBox: pk?.perBox ?? 1, boxItemId: pk?.boxItemId ?? "", extras });

export const products = {
  list(): Product[] {
    const rows = bd().prepare("SELECT * FROM BtlProduct WHERE active = 1").all() as ProductRow[];
    const rec = new Map<string, RecipeLine[]>();
    for (const r of bd().prepare("SELECT * FROM BtlRecipe").all() as (RecipeLine & { productId: string })[]) rec.set(r.productId, [...(rec.get(r.productId) ?? []), { itemId: r.itemId, qty: r.qty, per: r.per === "pack" ? "pack" : "unit" }]);
    const pk = new Map(packs.list().map((x) => [x.id, x]));
    return rows.map((p) => shapeProduct(p, pk.get(p.packId), rec.get(p.id) ?? [])).sort((a, b) => a.name.localeCompare(b.name));
  },
  /** One product (cheap: called inside loops over orders and runs) */
  get(id: string): Product | null {
    const p = bd().prepare("SELECT * FROM BtlProduct WHERE id = ? AND active = 1").get(id) as ProductRow | undefined;
    if (!p) return null;
    const rec = (bd().prepare("SELECT * FROM BtlRecipe WHERE productId = ?").all(id) as RecipeLine[]).map((r) => ({ itemId: r.itemId, qty: r.qty, per: r.per === "pack" ? "pack" as const : "unit" as const }));
    return shapeProduct(p, packs.get(p.packId) ?? undefined, rec);
  },
  /** A finished product: makes its FG item (stocked in boxes, batch-tracked) */
  create(v: { brandId: string; sizeMl: number; packId: string; sleeveItemId?: string | null; capItemId?: string | null; mrp?: number; wastePct?: number | null; name?: string }): Product | string {
    const brand = brands.get(v.brandId), pk = packs.get(v.packId);
    if (!brand) return "Choose the brand";
    if (!v.sizeMl) return "Choose the bottle size";
    if (!pk) return "Choose the pack format";
    const sleeve = v.sleeveItemId ? materials.get(v.sleeveItemId) : null, cap = v.capItemId ? materials.get(v.capItemId) : null;
    if (v.sleeveItemId && sleeve?.kind !== "sleeve") return "Choose a sleeve";
    if (v.capItemId && cap?.kind !== "cap") return "Choose a cap";
    const t = plantSettings().terms;
    const name = (v.name?.trim() || `${brand.name} ${v.sizeMl} ${t.sizeUnit} × ${pk.perBox}`).slice(0, 200);
    if (products.list().some((p) => p.name.toLowerCase() === name.toLowerCase())) return `${name} already exists`;
    const it = items.create({ name, description: `${pk.perBox} ${t.units} per ${t.pack}`, sku: null, hsn: null, unit: t.pack.slice(0, 12), category: "Finished goods", barcode: null, rate: (v.mrp ?? 0) * pk.perBox, costRate: 0, gstRate: 18,
      reorderLevel: 0, trackStock: true, supplierId: null, tracking: "batch" });
    const id = createId();
    bd().prepare("INSERT INTO BtlProduct (id, itemId, brandId, sizeMl, sleeveItemId, capItemId, packId, mrp, wastePct, createdAt) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(id, it.id, brand.id, v.sizeMl, sleeve?.itemId ?? null, cap?.itemId ?? null, pk.id, v.mrp ?? 0, v.wastePct ?? null, now());
    return products.get(id)!;
  },
  update(id: string, v: { sleeveItemId?: string | null; capItemId?: string | null; mrp?: number; wastePct?: number | null }) {
    const p = products.get(id);
    if (!p) return "Not found";
    bd().prepare("UPDATE BtlProduct SET sleeveItemId = ?, capItemId = ?, mrp = ?, wastePct = ? WHERE id = ?")
      .run(v.sleeveItemId === undefined ? p.sleeveItemId : v.sleeveItemId, v.capItemId === undefined ? p.capItemId : v.capItemId, v.mrp ?? p.mrp, v.wastePct === undefined ? p.wastePct : v.wastePct, id);
    return products.get(id)!;
  },
  /** Extra materials per unit or per pack (preform, liquid in litres, shrink film…), on top of sleeve, cap and box */
  setRecipe(id: string, lines: RecipeLine[]): string | null {
    const p = products.get(id);
    if (!p) return "Not found";
    const fixed = new Set([p.sleeveItemId, p.capItemId, p.boxItemId, p.itemId].filter(Boolean));
    for (const l of lines) {
      if (!items.get(l.itemId)) return "Unknown material";
      if (fixed.has(l.itemId)) return `${items.get(l.itemId)!.name} is already in this product`;
      if (!Number.isFinite(l.qty) || l.qty <= 0 || l.qty > 1e6) return "Enter how much goes in (more than 0)";
    }
    const g = bd();
    g.transaction(() => {
      g.prepare("DELETE FROM BtlRecipe WHERE productId = ?").run(id);
      for (const l of lines) g.prepare("INSERT OR REPLACE INTO BtlRecipe (productId, itemId, qty, per) VALUES (?,?,?,?)").run(id, l.itemId, r3(l.qty), l.per === "pack" ? "pack" : "unit");
    })();
    return null;
  },
};

export const plants = {
  list() {
    const codes = new Map((bd().prepare("SELECT locationId, code FROM BtlPlant").all() as { locationId: string; code: string }[]).map((r) => [r.locationId, r.code]));
    return locations.list().map((l) => ({ id: l.id, name: l.name, code: codes.get(l.id) ?? (l.name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "PL") }));
  },
  setCode(locationId: string, code: string) { bd().prepare("INSERT INTO BtlPlant (locationId, code) VALUES (?,?) ON CONFLICT(locationId) DO UPDATE SET code = excluded.code").run(locationId, code.trim().toUpperCase().slice(0, 6)); },
  /** Plants a person works at (empty = all) */
  forUser(userId: string): string[] { return (bd().prepare("SELECT locationId FROM BtlUserPlant WHERE userId = ?").all(userId) as { locationId: string }[]).map((r) => r.locationId); },
  setForUser(userId: string, ids: string[]) { const g = bd(); g.transaction(() => { g.prepare("DELETE FROM BtlUserPlant WHERE userId = ?").run(userId); for (const id of ids) g.prepare("INSERT INTO BtlUserPlant (userId, locationId) VALUES (?,?)").run(userId, id); })(); },
};

// ── Bill of materials ────────────────────────────────────────────────────────

/** Materials one product run uses: sleeves and caps per bottle, boxes per box (+ wastage allowance when planning) */
export function bomFor(p: Product, bottles: number, allowPct = 0) {
  const boxes = Math.ceil(bottles / p.perBox);
  const out: { itemId: string; kind: string; qty: number }[] = [];
  const up = (n: number) => Math.ceil(n * (1 + allowPct / 100));
  if (p.sleeveItemId) out.push({ itemId: p.sleeveItemId, kind: "sleeve", qty: up(bottles) });
  if (p.capItemId) out.push({ itemId: p.capItemId, kind: "cap", qty: up(bottles) });
  if (p.boxItemId) out.push({ itemId: p.boxItemId, kind: "box", qty: up(boxes) });
  for (const x of p.extras) out.push({ itemId: x.itemId, kind: "other", qty: r3(x.qty * (x.per === "pack" ? boxes : bottles) * (1 + allowPct / 100)) });
  return out;
}

// ── Sales orders ─────────────────────────────────────────────────────────────

export const ORDER_STATUS = ["draft", "confirmed", "ready", "production", "packed", "part_dispatched", "dispatched", "closed", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUS)[number];
export type Order = { id: string; number: number; ref: string; date: string; locationId: string; party: string; contactId: string | null; productId: string; bottles: number; rate: number;
  deliverTo: string | null; materialBy: string | null; requiredDate: string | null; status: OrderStatus; notes: string | null; createdBy: string | null; createdAt: string; updatedAt: string };
export const soRef = (n: number) => `SO-${String(n).padStart(4, "0")}`;
const OPEN_FOR_MATERIAL: OrderStatus[] = ["confirmed", "ready", "production"];

export const orders = {
  list(f: { status?: string; locationIds?: string[] } = {}): Order[] {
    const rows = bd().prepare("SELECT * FROM BtlOrder ORDER BY number DESC LIMIT 2000").all() as Omit<Order, "ref">[];
    return rows.map((o) => ({ ...o, ref: soRef(o.number) }))
      .filter((o) => (!f.status || (f.status === "open" ? !["closed", "cancelled", "dispatched"].includes(o.status) : o.status === f.status)) && (!f.locationIds?.length || f.locationIds.includes(o.locationId)));
  },
  get(id: string): Order | null { const o = bd().prepare("SELECT * FROM BtlOrder WHERE id = ?").get(id) as Omit<Order, "ref"> | undefined; return o ? { ...o, ref: soRef(o.number) } : null; },
  create(v: Omit<Order, "id" | "number" | "ref" | "status" | "createdAt" | "updatedAt">): Order {
    const g = bd(), id = createId(), t = now();
    const n = ((g.prepare("SELECT max(number) n FROM BtlOrder").get() as { n: number | null }).n ?? 0) + 1;
    g.prepare(`INSERT INTO BtlOrder (id, number, date, locationId, party, contactId, productId, bottles, rate, deliverTo, materialBy, requiredDate, notes, createdBy, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, n, v.date, v.locationId, v.party, v.contactId, v.productId, v.bottles, v.rate, v.deliverTo, v.materialBy, v.requiredDate, v.notes, v.createdBy, t, t);
    return orders.get(id)!;
  },
  update(id: string, v: Partial<Pick<Order, "date" | "party" | "productId" | "bottles" | "rate" | "deliverTo" | "materialBy" | "requiredDate" | "notes" | "locationId">>) {
    const o = orders.get(id)!;
    const m = { ...o, ...v };
    bd().prepare("UPDATE BtlOrder SET date=?, party=?, productId=?, bottles=?, rate=?, deliverTo=?, materialBy=?, requiredDate=?, notes=?, locationId=?, updatedAt=? WHERE id=?")
      .run(m.date, m.party, m.productId, m.bottles, m.rate, m.deliverTo, m.materialBy, m.requiredDate, m.notes, m.locationId, now(), id);
    return orders.get(id)!;
  },
  setStatus(id: string, s: OrderStatus) { bd().prepare("UPDATE BtlOrder SET status = ?, updatedAt = ? WHERE id = ?").run(s, now(), id); },
  /** Packed and dispatched so far */
  progress(o: Order) {
    const g = bd();
    const r = g.prepare("SELECT COALESCE(sum(filled),0) filled, COALESCE(sum(boxes),0) boxes FROM BtlRun WHERE orderId = ? AND status = 'approved'").get(o.id) as { filled: number; boxes: number };
    const dsp = g.prepare("SELECT COALESCE(sum(boxes),0) boxes FROM BtlDispatch WHERE orderId = ? AND status = 'done'").get(o.id) as { boxes: number };
    const p = products.get(o.productId);
    const per = p?.perBox ?? 1;
    const orderedBoxes = Math.ceil(o.bottles / per);
    return { orderedBoxes, filled: r.filled, packed: r.boxes, dispatched: dsp.boxes, pendingBoxes: Math.max(0, orderedBoxes - dsp.boxes), perBox: per };
  },
  /** Move an order along from what has happened (never backwards past closed/cancelled/draft) */
  refresh(id: string) {
    const o = orders.get(id);
    if (!o || ["draft", "closed", "cancelled"].includes(o.status)) return;
    const pr = orders.progress(o);
    let s: OrderStatus;
    if (pr.dispatched >= pr.orderedBoxes) s = "dispatched";
    else if (pr.dispatched > 0) s = "part_dispatched";
    else if (pr.packed >= pr.orderedBoxes) s = "packed";
    else if (pr.packed > 0 || pr.filled > 0) s = "production";
    else s = materialCheck(o).short.length ? "confirmed" : "ready";
    if (s !== o.status) orders.setStatus(id, s);
  },
};

/** Material still needed by open orders (what's left to make), per plant and item */
export function reserved(exceptOrderId?: string): Map<string, number> {
  const m = new Map<string, number>();
  const allow = plantSettings().wasteAllowPct;
  for (const o of orders.list().filter((x) => OPEN_FOR_MATERIAL.includes(x.status) && x.id !== exceptOrderId)) {
    const p = products.get(o.productId);
    if (!p) continue;
    const left = Math.max(0, o.bottles - orders.progress(o).filled);
    if (!left) continue;
    for (const b of bomFor(p, left, p.wastePct ?? allow)) m.set(`${o.locationId}|${b.itemId}`, (m.get(`${o.locationId}|${b.itemId}`) ?? 0) + b.qty);
  }
  return m;
}

/** What an order needs vs free stock at its plant (stock − other open orders' needs) */
export function materialCheck(o: Pick<Order, "id" | "productId" | "bottles" | "locationId">) {
  const p = products.get(o.productId);
  if (!p) return { lines: [], short: [] };
  const res = reserved(o.id);
  const made = orders.get(o.id) ? orders.progress(orders.get(o.id)!).filled : 0;
  const lines = bomFor(p, Math.max(0, o.bottles - made), p.wastePct ?? plantSettings().wasteAllowPct).map((b) => {
    const it = items.get(b.itemId);
    const stock = it?.byLocation[o.locationId] ?? 0;
    const free = r3(stock - (res.get(`${o.locationId}|${b.itemId}`) ?? 0));
    const mat = materials.get(b.itemId);
    return { itemId: b.itemId, name: it?.name ?? "", kind: b.kind, need: b.qty, stock, free, short: Math.max(0, r3(b.qty - Math.max(0, free))), supplierId: it?.supplierId ?? null, client: mat ? materialOwner(mat) : null };
  });
  return { lines, short: lines.filter((l) => l.short > 0) };
}

// ── Production runs ──────────────────────────────────────────────────────────

export type Run = { id: string; number: number; date: string; shift: string | null; locationId: string; orderId: string | null; productId: string; filled: number; loosePrev: number; rejected: number; test: number;
  boxes: number; looseLeft: number; sleeveWaste: number; capWaste: number; boxWaste: number; extraWaste: string | null; qc: "pass" | "fail" | null; qcBy: string | null; qcAt: string | null; qcNote: string | null;
  batchNo: string; status: "pending" | "approved" | "reversed" | "discarded"; groupId: string | null; notes: string | null;
  createdBy: string | null; createdAt: string; updatedAt: string; approvedBy: string | null; approvedAt: string | null };

/** Loose bottles left by the last run of this product at this plant */
export function loosePrevFor(productId: string, locationId: string, exceptId?: string): number {
  const r = bd().prepare("SELECT looseLeft FROM BtlRun WHERE productId = ? AND locationId = ? AND status IN ('approved','pending') AND id != ? ORDER BY date DESC, number DESC LIMIT 1").get(productId, locationId, exceptId ?? "") as { looseLeft: number } | undefined;
  return r?.looseLeft ?? 0;
}

/** The numbers of a run: good bottles, the boxes they make, loose left, wastage % per material */
export function runMaths(v: { filled: number; loosePrev: number; rejected: number; test: number; boxes: number; sleeveWaste: number; capWaste: number; boxWaste: number }, perBox: number) {
  const good = v.loosePrev + v.filled - v.rejected - v.test;
  const maxBoxes = Math.max(0, Math.floor(good / perBox));
  const looseLeft = good - v.boxes * perBox;
  const pct = (w: number, used: number) => (used + w > 0 ? Math.round((w / (used + w)) * 10000) / 100 : 0);
  return { good, maxBoxes, looseLeft, sleevePct: pct(v.sleeveWaste, v.filled), capPct: pct(v.capWaste, v.filled), boxPct: pct(v.boxWaste, v.boxes) };
}

/** Wastage of a product's extra materials on a run, by item */
export const extraWasteOf = (r: Pick<Run, "extraWaste">): Record<string, number> => { try { return r.extraWaste ? (JSON.parse(r.extraWaste) as Record<string, number>) : {}; } catch { return {}; } };

export function nextBatchNo(locationId: string, date: string): string {
  const code = plants.list().find((p) => p.id === locationId)?.code ?? "PL";
  const base = `${plantSettings().batchPrefix}-${code}-${date.slice(2).replace(/-/g, "")}`;
  const n = (bd().prepare("SELECT count(*) n FROM BtlRun WHERE batchNo LIKE ?").get(`${base}-%`) as { n: number }).n + 1;
  return `${base}-${String(n).padStart(2, "0")}`;
}

export const runs = {
  list(f: { status?: string; locationIds?: string[]; from?: string; to?: string; productId?: string; orderId?: string } = {}): Run[] {
    const where: string[] = [], args: string[] = [];
    if (f.status) { where.push("status = ?"); args.push(f.status); } else where.push("status != 'discarded'");
    if (f.from) { where.push("date >= ?"); args.push(f.from); }
    if (f.to) { where.push("date <= ?"); args.push(f.to); }
    if (f.productId) { where.push("productId = ?"); args.push(f.productId); }
    if (f.orderId) { where.push("orderId = ?"); args.push(f.orderId); }
    return (bd().prepare(`SELECT * FROM BtlRun WHERE ${where.join(" AND ")} ORDER BY date DESC, number DESC LIMIT 3000`).all(...args) as Run[]).filter((r) => !f.locationIds?.length || f.locationIds.includes(r.locationId));
  },
  get(id: string) { return (bd().prepare("SELECT * FROM BtlRun WHERE id = ?").get(id) as Run | undefined) ?? null; },
  create(v: Omit<Run, "id" | "number" | "looseLeft" | "batchNo" | "status" | "groupId" | "createdAt" | "updatedAt" | "approvedBy" | "approvedAt" | "qc" | "qcBy" | "qcAt" | "qcNote"> & { looseLeft: number }): Run {
    const g = bd(), id = createId(), t = now();
    const n = ((g.prepare("SELECT max(number) n FROM BtlRun").get() as { n: number | null }).n ?? 0) + 1;
    g.prepare(`INSERT INTO BtlRun (id, number, date, shift, locationId, orderId, productId, filled, loosePrev, rejected, test, boxes, looseLeft, sleeveWaste, capWaste, boxWaste, extraWaste, batchNo, notes, createdBy, createdAt, updatedAt)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, n, v.date, v.shift, v.locationId, v.orderId, v.productId, v.filled, v.loosePrev, v.rejected, v.test, v.boxes, v.looseLeft,
      v.sleeveWaste, v.capWaste, v.boxWaste, v.extraWaste ?? null, nextBatchNo(v.locationId, v.date), v.notes, v.createdBy, t, t);
    return runs.get(id)!;
  },
  update(id: string, v: Partial<Run>) {
    const r = runs.get(id)!; const m = { ...r, ...v };
    bd().prepare(`UPDATE BtlRun SET date=?, shift=?, orderId=?, filled=?, loosePrev=?, rejected=?, test=?, boxes=?, looseLeft=?, sleeveWaste=?, capWaste=?, boxWaste=?, extraWaste=?, notes=?, updatedAt=? WHERE id=?`)
      .run(m.date, m.shift, m.orderId, m.filled, m.loosePrev, m.rejected, m.test, m.boxes, m.looseLeft, m.sleeveWaste, m.capWaste, m.boxWaste, m.extraWaste ?? null, m.notes, now(), id);
    return runs.get(id)!;
  },
  setStatus(id: string, status: Run["status"]) { bd().prepare("UPDATE BtlRun SET status = ?, updatedAt = ? WHERE id = ?").run(status, now(), id); },
  /** Quality check result, when QC is switched on: approval needs a pass */
  setQc(id: string, result: "pass" | "fail", note: string | null, userId: string) { bd().prepare("UPDATE BtlRun SET qc = ?, qcNote = ?, qcBy = ?, qcAt = ?, updatedAt = ? WHERE id = ?").run(result, note, userId, now(), now(), id); },
  /** Approve: materials (used + wasted) out, finished boxes in under the run's batch no. Then it's locked. */
  approve(id: string, userId: string): { run: Run; low: LowHit[] } | { error: string } {
    const r = runs.get(id);
    if (!r) return { error: "Not found" };
    if (r.status !== "pending") return { error: "Only an entry waiting for approval can be approved" };
    if (plantSettings().qc && r.qc !== "pass") return { error: r.qc === "fail" ? "This batch failed the quality check: it can't be approved" : "Waiting for the quality check" };
    const p = products.get(r.productId);
    if (!p) return { error: "The product no longer exists" };
    const t = plantSettings().terms;
    const lines: { itemId: string; qty: number }[] = [];
    if (p.sleeveItemId && r.filled + r.sleeveWaste > 0) lines.push({ itemId: p.sleeveItemId, qty: r.filled + r.sleeveWaste });
    if (p.capItemId && r.filled + r.capWaste > 0) lines.push({ itemId: p.capItemId, qty: r.filled + r.capWaste });
    if (p.boxItemId && r.boxes + r.boxWaste > 0) lines.push({ itemId: p.boxItemId, qty: r.boxes + r.boxWaste });
    const xw = extraWasteOf(r);
    for (const x of p.extras) { const q = r3(x.qty * (x.per === "pack" ? r.boxes : r.filled) + (xw[x.itemId] ?? 0)); if (q > 0) lines.push({ itemId: x.itemId, qty: q }); }
    const wasted = [r.sleeveWaste && `${r.sleeveWaste} ${t.sleeve.toLowerCase()}`, r.capWaste && `${r.capWaste} ${t.cap.toLowerCase()}`, r.boxWaste && `${r.boxWaste} ${t.box.toLowerCase()}`,
      ...Object.entries(xw).filter(([, q]) => q > 0).map(([id, q]) => `${q} ${items.get(id)?.name ?? ""}`)].filter(Boolean);
    const note = `Run #${r.number} · batch ${r.batchNo} · ${r.filled} ${t.filled}${wasted.length ? ` · wasted ${wasted.join(", ")}` : ""}`;
    const g = bd();
    try {
      return g.transaction(() => {
        const used = recordMove({ kind: "out", date: r.date, locationId: r.locationId, refType: "btlrun", refId: r.id, note, lines }, userId);
        if ("error" in used) throw new Error(used.error);
        const unit = items.get(p.itemId)!;
        const cost = r.boxes ? Math.round(lines.reduce((s, l) => s + l.qty * (items.get(l.itemId)?.costRate ?? 0), 0) / r.boxes) : unit.costRate;
        let low = used.low;
        if (r.boxes > 0) {
          const made = recordMove({ kind: "in", date: r.date, locationId: r.locationId, refType: "btlrun", refId: r.id, note: `${note} · packed`, lines: [{ itemId: p.itemId, qty: r.boxes, batchNo: r.batchNo, costRate: cost }] }, userId);
          if ("error" in made) throw new Error(made.error);
          low = [...low, ...made.low];
        }
        g.prepare("UPDATE BtlRun SET status = 'approved', groupId = ?, approvedBy = ?, approvedAt = ?, updatedAt = ? WHERE id = ?").run(used.groupId, userId, now(), now(), r.id);
        if (r.orderId) orders.refresh(r.orderId);
        return { run: runs.get(id)!, low };
      })();
    } catch (e) { return { error: e instanceof Error ? e.message : "Couldn't approve" }; }
  },
  /** Undo an approved run: every stock movement it made is booked back (both stay in the history) */
  reverse(id: string, userId: string): string | null {
    const r = runs.get(id);
    if (!r || r.status !== "approved") return "Only an approved entry can be reversed";
    const groups = (bd().prepare("SELECT DISTINCT groupId FROM InvMove WHERE refType = 'btlrun' AND refId = ? AND kind != 'reversal'").all(r.id) as { groupId: string }[]).map((x) => x.groupId);
    const g = bd();
    try {
      g.transaction(() => {
        for (const gid of groups.reverse()) { const x = reverseMove(gid, userId, { allowRef: true }); if ("error" in x) throw new Error(x.error); }
        g.prepare("UPDATE BtlRun SET status = 'reversed', updatedAt = ? WHERE id = ?").run(now(), r.id);
        if (r.orderId) orders.refresh(r.orderId);
      })();
      return null;
    } catch (e) {
      const m = e instanceof Error ? e.message : "Couldn't reverse";
      return /^Only .*batch/.test(m) ? `${plantSettings().terms.packs[0].toUpperCase()}${plantSettings().terms.packs.slice(1)} from this run were already dispatched: reverse those dispatches first` : m;
    }
  },
};

// ── Dispatch ─────────────────────────────────────────────────────────────────

export type Dispatch = { id: string; number: number; challan: string; date: string; locationId: string; orderId: string | null; productId: string; boxes: number; damaged: number; vehicle: string | null; driver: string | null;
  deliverTo: string | null; invoiceNo: string | null; invoiceId: string | null; groupId: string | null; status: "done" | "reversed"; createdBy: string | null; createdAt: string };

export const dispatches = {
  list(f: { locationIds?: string[]; from?: string; to?: string; orderId?: string } = {}): Dispatch[] {
    return (bd().prepare("SELECT * FROM BtlDispatch ORDER BY date DESC, number DESC LIMIT 3000").all() as Dispatch[])
      .filter((x) => (!f.locationIds?.length || f.locationIds.includes(x.locationId)) && (!f.from || x.date >= f.from) && (!f.to || x.date <= f.to) && (!f.orderId || x.orderId === f.orderId));
  },
  get(id: string) { return (bd().prepare("SELECT * FROM BtlDispatch WHERE id = ?").get(id) as Dispatch | undefined) ?? null; },
  /** Never more than finished stock; batches oldest first; challan number made here */
  create(v: { date: string; locationId: string; orderId: string | null; productId: string; boxes: number; damaged: number; vehicle: string | null; driver: string | null; deliverTo: string | null; invoiceNo: string | null }, userId: string): { d: Dispatch; low: LowHit[] } | { error: string } {
    const p = products.get(v.productId);
    if (!p) return { error: "Choose the product" };
    if (!Number.isInteger(v.boxes) || v.boxes < 0 || !Number.isInteger(v.damaged) || v.damaged < 0 || v.boxes + v.damaged === 0) return { error: `Enter whole ${plantSettings().terms.packs} dispatched` };
    const have = items.get(p.itemId)?.byLocation[v.locationId] ?? 0;
    if (v.boxes + v.damaged > have + 1e-9) return { error: `Only ${have} ${plantSettings().terms.packs} of ${p.name} in finished stock at this plant. Dispatch can't be more than that.` };
    const g = bd();
    try {
      return g.transaction(() => {
        const n = ((g.prepare("SELECT max(number) n FROM BtlDispatch").get() as { n: number | null }).n ?? 0) + 1;
        const challan = `DC-${String(n).padStart(4, "0")}`;
        const id = createId();
        const lines = [{ itemId: p.itemId, qty: v.boxes }].filter((l) => l.qty > 0);
        let groupId: string | null = null; let low: LowHit[] = [];
        if (lines.length) { const m = recordMove({ kind: "out", date: v.date, locationId: v.locationId, refType: "btldisp", refId: id, note: `Dispatch ${challan}${v.deliverTo ? ` → ${v.deliverTo}` : ""}`, lines }, userId); if ("error" in m) throw new Error(m.error); groupId = m.groupId; low = m.low; }
        if (v.damaged > 0) { const m = recordMove({ kind: "out", date: v.date, locationId: v.locationId, refType: "btldisp", refId: id, note: `Damaged / replacement · ${challan}`, lines: [{ itemId: p.itemId, qty: v.damaged }] }, userId); if ("error" in m) throw new Error(m.error); groupId ??= m.groupId; low = [...low, ...m.low]; }
        g.prepare(`INSERT INTO BtlDispatch (id, number, challan, date, locationId, orderId, productId, boxes, damaged, vehicle, driver, deliverTo, invoiceNo, groupId, createdBy, createdAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(id, n, challan, v.date, v.locationId, v.orderId, v.productId, v.boxes, v.damaged, v.vehicle, v.driver, v.deliverTo, v.invoiceNo, groupId, userId, now());
        if (v.orderId) orders.refresh(v.orderId);
        return { d: dispatches.get(id)!, low };
      })();
    } catch (e) { return { error: e instanceof Error ? e.message : "Couldn't save" }; }
  },
  setInvoice(id: string, invoiceId: string | null, invoiceNo: string | null) { bd().prepare("UPDATE BtlDispatch SET invoiceId = ?, invoiceNo = ? WHERE id = ?").run(invoiceId, invoiceNo, id); },
  reverse(id: string, userId: string): string | null {
    const x = dispatches.get(id);
    if (!x || x.status !== "done") return "Already reversed";
    const groups = (bd().prepare("SELECT DISTINCT groupId FROM InvMove WHERE refType = 'btldisp' AND refId = ? AND kind != 'reversal'").all(id) as { groupId: string }[]).map((r) => r.groupId);
    const g = bd();
    try {
      g.transaction(() => {
        for (const gid of groups) { const r = reverseMove(gid, userId, { allowRef: true }); if ("error" in r) throw new Error(r.error); }
        g.prepare("UPDATE BtlDispatch SET status = 'reversed' WHERE id = ?").run(id);
        if (x.orderId) orders.refresh(x.orderId);
      })();
      return null;
    } catch (e) { return e instanceof Error ? e.message : "Couldn't reverse"; }
  },
};

// ── Goods receipts ───────────────────────────────────────────────────────────

export type GrnLine = { itemId: string; name: string; received: number; rejected: number; lot: string | null };
export type Grn = { id: string; number: number; ref: string; date: string; locationId: string; vendorId: string; vendorName: string; invoiceNo: string; poId: string | null; lines: GrnLine[]; groupId: string | null;
  photoId: string | null; status: "done" | "reversed"; createdBy: string | null; createdAt: string };
export const grnRef = (n: number) => `GRN-${String(n).padStart(4, "0")}`;

export const grns = {
  list(f: { locationIds?: string[]; from?: string; to?: string } = {}): Grn[] {
    return (bd().prepare("SELECT * FROM BtlGrn ORDER BY number DESC LIMIT 3000").all() as (Omit<Grn, "lines" | "ref"> & { lines: string })[])
      .map((x) => ({ ...x, ref: grnRef(x.number), lines: JSON.parse(x.lines) as GrnLine[] }))
      .filter((x) => (!f.locationIds?.length || f.locationIds.includes(x.locationId)) && (!f.from || x.date >= f.from) && (!f.to || x.date <= f.to));
  },
  get(id: string) { return grns.list().find((x) => x.id === id) ?? null; },
  duplicate(vendorId: string, invoiceNo: string) { return !!bd().prepare("SELECT 1 FROM BtlGrn WHERE vendorId = ? AND invoiceNo = ? COLLATE NOCASE AND status = 'done'").get(vendorId, invoiceNo.trim()); },
  /** Stock goes up by received − rejected. With a PO, it's received against that PO. */
  create(v: { date: string; locationId: string; vendorId: string; vendorName: string; invoiceNo: string; poId: string | null; photoId: string | null; lines: { itemId: string; received: number; rejected: number; lot: string | null; poLineId?: string | null }[] }, userId: string): { grn: Grn; low: LowHit[] } | { error: string } {
    const fromClient = v.vendorId.startsWith("client:");
    if (!v.invoiceNo.trim()) return { error: fromClient ? "Enter the client's challan number" : "Enter the supplier's invoice number" };
    if (grns.duplicate(v.vendorId, v.invoiceNo)) return { error: `Invoice ${v.invoiceNo} from ${v.vendorName} is already received` };
    const ls = v.lines.filter((l) => l.received > 0);
    if (!ls.length) return { error: "Enter what arrived" };
    for (const l of ls) {
      if (!Number.isFinite(l.received) || !Number.isFinite(l.rejected) || l.rejected < 0 || l.rejected > l.received) return { error: "Rejected can't be more than received" };
      const it = items.get(l.itemId);
      if (!it) return { error: "Unknown material" };
      const mat = materials.get(l.itemId);
      if (fromClient && (!mat?.clientSupplied || !sameParty(materialOwner(mat), v.vendorName))) return { error: `${it.name} isn't ${v.vendorName}'s material` };
      if (!fromClient && mat?.clientSupplied) return { error: `${it.name} is supplied by the client: receive it as material from the client` };
      if (it.tracking === "batch" && !l.lot?.trim()) return { error: `Enter the lot no. for ${it.name}` };
    }
    const g = bd();
    try {
      return g.transaction(() => {
        const n = ((g.prepare("SELECT max(number) n FROM BtlGrn").get() as { n: number | null }).n ?? 0) + 1;
        const id = createId();
        let groupId: string | null = null; let low: LowHit[] = [];
        const good = ls.filter((l) => l.received - l.rejected > 0);
        if (good.length) {
          if (v.poId && fromClient) throw new Error("Client material isn't received on a purchase order");
          if (v.poId) {
            const po = purchases.get(v.poId);
            if (!po) throw new Error("Purchase order not found");
            const r = purchases.receive(v.poId, { date: v.date, locationId: v.locationId, note: `${grnRef(n)} · invoice ${v.invoiceNo}`, lines: good.map((l) => ({ lineId: l.poLineId || po.lines.find((x) => x.itemId === l.itemId)?.id || "", qty: l.received - l.rejected, batchNo: l.lot, expiry: null })) }, userId);
            if ("error" in r) throw new Error(r.error);
            groupId = (g.prepare("SELECT groupId FROM InvMove WHERE refType = 'po' AND refId = ? ORDER BY createdAt DESC LIMIT 1").get(v.poId) as { groupId: string }).groupId;
            low = r.low;
          } else {
            const m = recordMove({ kind: "in", date: v.date, locationId: v.locationId, refType: "btlgrn", refId: id, note: `${grnRef(n)} · ${v.vendorName} · ${fromClient ? "client challan" : "invoice"} ${v.invoiceNo}`,
              lines: good.map((l) => ({ itemId: l.itemId, qty: l.received - l.rejected, batchNo: l.lot })) }, userId);
            if ("error" in m) throw new Error(m.error);
            groupId = m.groupId; low = m.low;
          }
        }
        const lines: GrnLine[] = ls.map((l) => ({ itemId: l.itemId, name: items.get(l.itemId)?.name ?? "", received: l.received, rejected: l.rejected, lot: l.lot?.trim() || null }));
        g.prepare("INSERT INTO BtlGrn (id, number, date, locationId, vendorId, vendorName, invoiceNo, poId, lines, groupId, photoId, createdBy, createdAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
          .run(id, n, v.date, v.locationId, v.vendorId, v.vendorName, v.invoiceNo.trim(), v.poId, JSON.stringify(lines), groupId, v.photoId, userId, now());
        // Orders waiting on material may be ready now
        for (const o of orders.list({ status: "confirmed" })) orders.refresh(o.id);
        return { grn: grns.get(id)!, low };
      })();
    } catch (e) { return { error: e instanceof Error ? e.message : "Couldn't save" }; }
  },
};

export const grnReverse = (id: string, userId: string): string | null => {
  const x = grns.get(id);
  if (!x || x.status !== "done") return "Already reversed";
  if (x.poId) return "Received on a purchase order: correct it with a stock count";
  if (!x.groupId) { bd().prepare("UPDATE BtlGrn SET status = 'reversed' WHERE id = ?").run(id); return null; }
  const r = reverseMove(x.groupId, userId, { allowRef: true });
  if ("error" in r) return r.error;
  bd().prepare("UPDATE BtlGrn SET status = 'reversed', reversalGroupId = ? WHERE id = ?").run(r.groupId, id);
  return null;
};

export { tracking };
