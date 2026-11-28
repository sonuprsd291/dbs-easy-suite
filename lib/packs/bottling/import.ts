/**
 * Private Label Plant pack: bring opening balances in from a spreadsheet.
 * Two layouts are understood:
 *  - the plant's old tracking workbook (a "Live Material" sheet of balances, plus production / inward history used to work out sizes and pack formats)
 *  - the import template: Plant | Type | Brand | Size ml | Cap type | Bottles per box | Quantity
 * preview() never writes; commit() creates brands, materials, pack formats and products as needed and books opening stock.
 */
import db from "@/lib/db";
import { vendors } from "@/lib/accounts-db";
import { items, locations, recordMove, type MoveLine } from "@/lib/inventory-db";
import type { Cell, Sheet } from "@/lib/xlsx-read";
import { brands, materials, packs, plantSettings, products, r3 } from "./db";

export type ImpType = "sleeve" | "cap" | "box" | "fg";
export type ImpRow = { type: ImpType; plant: string; brand: string | null; sizeMl: number | null; capType: string | null; perBox: number | null; qty: number; note: string | null };
export type Preview = { layout: "old" | "template"; plants: string[]; rows: ImpRow[]; suppliers: { name: string; exists: boolean }[]; importedAt: string | null; warnings: string[] };

const str = (c: Cell | undefined) => (c === null || c === undefined ? "" : String(c).trim());
const low = (c: Cell | undefined) => str(c).toLowerCase();
const sizeOf = (c: Cell | undefined) => { const m = /(\d{2,5})\s*ml/i.exec(str(c)) ?? /^(\d{2,5})$/.exec(str(c)); return m ? Number(m[1]) : null; };
const perBoxOf = (c: Cell | undefined) => { const m = /(\d{1,4})\s*(?:bottles?|btl|pcs)?\s*\/\s*box/i.exec(str(c)) ?? /^(\d{1,4})$/.exec(str(c)); return m ? Number(m[1]) : null; };
const capOf = (c: Cell | undefined) => str(c).replace(/\s+cap$/i, "").trim() || null;
const num = (c: Cell | undefined) => (typeof c === "number" ? c : Number(str(c).replace(/,/g, "")));
const TYPE: Record<string, ImpType> = { sleeve: "sleeve", sleeves: "sleeve", cap: "cap", caps: "cap", box: "box", boxes: "box", "corrugated box": "box", "corrugated boxes": "box", carton: "box", cartons: "box",
  fg: "fg", "finished goods": "fg", "finished good": "fg", "finished": "fg", product: "fg" };

/** Most common value of f(row) for rows matching a brand */
function commonest<T>(xs: T[]): T | null {
  const c = new Map<string, { v: T; n: number }>();
  for (const x of xs) { if (x === null || x === undefined) continue; const k = JSON.stringify(x); c.set(k, { v: x, n: (c.get(k)?.n ?? 0) + 1 }); }
  return [...c.values()].sort((a, b) => b.n - a.n)[0]?.v ?? null;
}

/** Find a header row containing all the given labels; returns its index and a column finder */
function header(rows: Cell[][], labels: string[]) {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const r = (rows[i] ?? []).map(low);
    if (labels.every((l) => r.includes(l))) return { i, col: (l: string, from = 0) => r.indexOf(l, from) };
  }
  return null;
}

function fromOld(sheets: Sheet[]): Omit<Preview, "importedAt"> | null {
  const live = sheets.find((s) => /live material/i.test(s.name));
  if (!live) return null;
  const h = header(live.rows, ["sleeve brand", "current balance"]);
  if (!h) return null;
  const warnings: string[] = [];
  // History: what size / pack / cap each brand is made in (production first, then inward and outward)
  const prod = sheets.find((s) => /production sheet/i.test(s.name));
  const ph = prod && header(prod.rows, ["brand", "size", "box type"]);
  const made = ph ? prod!.rows.slice(ph.i + 1).filter((r) => str(r[ph.col("brand")])).map((r) => ({ brand: low(r[ph.col("brand")]), size: sizeOf(r[ph.col("size")]), perBox: perBoxOf(r[ph.col("box type")]), cap: ph.col("cap type") >= 0 ? capOf(r[ph.col("cap type")]) : null })) : [];
  const inward = sheets.find((s) => /stock inward/i.test(s.name));
  const ih = inward && header(inward.rows, ["material type", "brand", "size"]);
  const inRows = ih ? inward!.rows.slice(ih.i + 1).filter((r) => str(r[ih.col("brand")])).map((r) => ({ type: low(r[ih.col("material type")]), brand: low(r[ih.col("brand")]), size: sizeOf(r[ih.col("size")]), supplier: ih.col("supplier") >= 0 ? str(r[ih.col("supplier")]) : "" })) : [];
  const sizesFor = (b: string) => [...new Set([...made.filter((m) => m.brand === b).map((m) => m.size), ...inRows.filter((x) => x.brand === b && x.type.startsWith("sleeve")).map((x) => x.size)].filter((x): x is number => !!x))];
  const perBoxFor = (b: string) => commonest(made.filter((m) => m.brand === b).map((m) => m.perBox)) ?? commonest(made.map((m) => m.perBox)) ?? 24;

  const rows: ImpRow[] = [];
  const body = live.rows.slice(h.i + 1);
  const add = (type: ImpType, plant: string, brand: string | null, qty: number, extra: Partial<ImpRow> = {}) => {
    let note: string | null = extra.note ?? null;
    if (!Number.isFinite(qty)) return;
    if (qty < 0) { note = `The old sheet shows ${qty.toLocaleString("en-IN")}: count it and enter the real number`; qty = 0; }
    rows.push({ type, plant, brand, sizeMl: null, capType: null, perBox: null, qty, note, ...extra, ...(note ? { note } : {}) });
  };
  // Sleeves: Plant Name | Sleeve Brand | Current Balance
  const sb = h.col("sleeve brand"), sq = h.col("current balance");
  for (const r of body) {
    const brand = str(r[sb]); if (!brand || /^total/i.test(str(r[sb - 1]))) continue;
    const plant = str(r[sb - 1]) || "Plant"; const sizes = sizesFor(brand.toLowerCase());
    add("sleeve", plant, brand, num(r[sq]), { sizeMl: sizes.length === 1 ? sizes[0] : null, note: sizes.length > 1 ? `Made in ${sizes.map((s) => `${s} ml`).join(" and ")}: choose the size, or split the balance` : sizes.length ? null : "Choose the size" });
  }
  // Caps: Plant | Cap Type | Balance
  const ct = h.col("cap type");
  if (ct >= 0) for (const r of body) {
    const cap = capOf(r[ct]); if (!cap || /^total/i.test(str(r[ct - 1]))) continue;
    add("cap", str(r[ct - 1]) || "Plant", null, num(r[ct + 1]), { capType: cap });
  }
  // Finished goods: Plant | Brand | Boxes in Stock | Pcs in Stock
  const fb = h.col("boxes in stock");
  if (fb >= 0) for (const r of body) {
    const brand = str(r[fb - 1]); if (!brand || /^total/i.test(str(r[fb - 2]))) continue;
    const b = brand.toLowerCase(); const boxes = num(r[fb]); if (!Number.isFinite(boxes)) continue;
    const sizes = [...new Set(made.filter((m) => m.brand === b).map((m) => m.size).filter(Boolean))] as number[];
    const whole = Math.floor(Math.max(0, boxes));
    add("fg", str(r[fb - 2]) || "Plant", brand, boxes < 0 ? boxes : whole, { sizeMl: sizes.length === 1 ? sizes[0] : null, perBox: perBoxFor(b), capType: commonest(made.filter((m) => m.brand === b).map((m) => m.cap)),
      note: boxes > whole + 1e-6 ? `${r3(boxes)} in the sheet: the part box is loose bottles, not counted` : sizes.length > 1 ? `Made in ${sizes.map((s) => `${s} ml`).join(" and ")}: choose the size, or split` : sizes.length ? null : whole ? "Choose the size" : null });
  }
  // Corrugated boxes: Plant | Corrugated Box | Current CB Balance
  const cb = h.col("corrugated box");
  if (cb >= 0) for (const r of body) {
    const brand = str(r[cb]); if (!brand || /^total/i.test(str(r[cb - 1]))) continue;
    add("box", str(r[cb - 1]) || "Plant", brand, num(r[cb + 1]), { perBox: perBoxFor(brand.toLowerCase()) });
  }
  // Suppliers: Master Data + inward, one spelling each
  const master = sheets.find((s) => /master data/i.test(s.name));
  const mh = master && header(master.rows, ["supplier"]);
  const names = [...(mh ? master!.rows.slice(mh.i + 1).map((r) => str(r[mh.col("supplier")])) : []), ...inRows.map((x) => x.supplier)].filter(Boolean);
  const suppliers = dedupeNames(names);
  if (rows.some((r) => r.note?.startsWith("The old sheet"))) warnings.push("Some balances are negative in the old sheet. They come in as 0: count those and put the real number in.");
  return { layout: "old", plants: [...new Set(rows.map((r) => r.plant))], rows, suppliers: suppliers.map((name) => ({ name, exists: !!vendors.findByName(name) })), warnings };
}

/** "ACME" and "Acme Packaging" are one supplier: keep the longest spelling */
function dedupeNames(names: string[]) {
  const out: string[] = [];
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const n of [...new Set(names.map((x) => x.replace(/\s+/g, " ").trim()))].sort((a, b) => b.length - a.length)) {
    if (out.some((o) => key(o).startsWith(key(n)) || key(n).startsWith(key(o)))) continue;
    out.push(n);
  }
  return out.sort();
}

function fromTemplate(sheets: Sheet[]): Omit<Preview, "importedAt"> | null {
  for (const s of sheets) {
    const h = header(s.rows, ["type", "quantity"]);
    if (!h) continue;
    const c = (l: string[]) => { for (const x of l) { const i = h.col(x); if (i >= 0) return i; } return -1; };
    const ci = { plant: c(["plant"]), type: h.col("type"), brand: c(["brand"]), size: c(["size ml", "size", "size (ml)"]), cap: c(["cap type", "cap"]), per: c(["bottles per box", "per box", "pack"]), qty: h.col("quantity") };
    const rows: ImpRow[] = []; const warnings: string[] = [];
    s.rows.slice(h.i + 1).forEach((r, i) => {
      const t = TYPE[low(r[ci.type])];
      if (!t) { if (r.some((x) => str(x))) warnings.push(`Row ${h.i + i + 2}: type should be Sleeve, Cap, Box or Finished goods`); return; }
      const qty = num(r[ci.qty]);
      rows.push({ type: t, plant: str(r[ci.plant]) || "Plant", brand: ci.brand >= 0 ? str(r[ci.brand]) || null : null, sizeMl: ci.size >= 0 ? sizeOf(r[ci.size]) : null, capType: ci.cap >= 0 ? capOf(r[ci.cap]) : null,
        perBox: ci.per >= 0 ? perBoxOf(r[ci.per]) : null, qty: Number.isFinite(qty) ? Math.max(0, qty) : 0, note: Number.isFinite(qty) && qty < 0 ? "Negative: entered as 0" : null });
    });
    return { layout: "template", plants: [...new Set(rows.map((r) => r.plant))], rows, suppliers: [], warnings };
  }
  return null;
}

export function preview(sheets: Sheet[]): Preview | { error: string } {
  const p = fromOld(sheets) ?? fromTemplate(sheets);
  if (!p) return { error: "Couldn't find balances in this file. Use the import template (Plant, Type, Brand, Size ml, Cap type, Bottles per box, Quantity) or the old tracking workbook." };
  if (!p.rows.length) return { error: "The file has no balances" };
  return { ...p, importedAt: db.settings.get("bottling.importedAt") || null };
}

// ── Commit ───────────────────────────────────────────────────────────────────

export type CommitRow = { type: ImpType; plantId: string; brand: string | null; sizeMl: number | null; capType: string | null; perBox: number | null; qty: number };
const GENERIC = /^(generic|universal|plain|house)$/i;

function ensureBrand(name: string) {
  const b = brands.list(true).find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
  if (b) return b;
  const r = brands.save({ name, party: GENERIC.test(name.trim()) ? null : name.trim(), kind: GENERIC.test(name.trim()) ? "generic" : "client" });
  if (typeof r === "string") throw new Error(r);
  return r;
}
function ensureSize(ml: number) {
  const s = plantSettings().sizes;
  if (!s.includes(ml)) db.settings.set("bottling.sizes", JSON.stringify([...s, ml].sort((a, b) => a - b)));
}
function ensureCapType(c: string) {
  const s = plantSettings().capTypes;
  const hit = s.find((x) => x.toLowerCase() === c.toLowerCase());
  if (hit) return hit;
  db.settings.set("bottling.capTypes", JSON.stringify([...s, c]));
  return c;
}
function ensureSleeve(brandId: string, ml: number) {
  ensureSize(ml);
  const m = materials.list().find((x) => x.kind === "sleeve" && x.brandId === brandId && x.sizeMl === ml);
  if (m) return m.itemId;
  const r = materials.create({ kind: "sleeve", brandId, sizeMl: ml });
  if (typeof r === "string") throw new Error(r);
  return r.itemId;
}
function ensureCap(c: string) {
  const type = ensureCapType(c);
  const m = materials.list().find((x) => x.kind === "cap" && x.capType?.toLowerCase() === type.toLowerCase());
  if (m) return m.itemId;
  const r = materials.create({ kind: "cap", capType: type });
  if (typeof r === "string") throw new Error(r);
  return r.itemId;
}
/** The pack format "<n>/box <brand>" and its box SKU */
function ensurePack(brand: string, perBox: number) {
  const name = `${perBox}/box ${brand}`;
  const p = packs.list().find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (p) return p;
  const existingBox = materials.list().find((m) => m.kind === "box" && m.name.toLowerCase() === `box – ${name}`.toLowerCase());
  const r = packs.create({ name, perBox, boxItemId: existingBox?.itemId ?? null, boxName: `Box – ${name}` });
  if (typeof r === "string") throw new Error(r);
  return r;
}
function ensureProduct(brandName: string, ml: number, perBox: number, cap: string | null) {
  const b = ensureBrand(brandName); ensureSize(ml);
  const pk = ensurePack(brandName, perBox);
  const p = products.list().find((x) => x.brandId === b.id && x.sizeMl === ml && x.perBox === perBox);
  if (p) return p;
  const r = products.create({ brandId: b.id, sizeMl: ml, packId: pk.id, sleeveItemId: ensureSleeve(b.id, ml), capItemId: cap ? ensureCap(cap) : null });
  if (typeof r === "string") throw new Error(r);
  return r;
}

export function commit(v: { date: string; rows: CommitRow[]; suppliers: string[] }, userId: string): { made: number; lines: number; suppliers: number } | { error: string } {
  const byPlant = new Map<string, MoveLine[]>();
  let made = 0;
  const before = materials.list().length + products.list().length;
  try {
    for (const [i, r] of v.rows.entries()) {
      const at = `Row ${i + 1}`;
      if (!locations.get(r.plantId)?.active) throw new Error(`${at}: choose the plant`);
      if (!Number.isFinite(r.qty) || r.qty < 0) throw new Error(`${at}: quantity must be 0 or more`);
      let itemId: string; let batch: string | null = null;
      if (r.type === "sleeve") { if (!r.brand || !r.sizeMl) throw new Error(`${at}: a sleeve needs its brand and size`); itemId = ensureSleeve(ensureBrand(r.brand).id, r.sizeMl); }
      else if (r.type === "cap") { if (!r.capType) throw new Error(`${at}: a cap needs its cap type`); itemId = ensureCap(r.capType); }
      else if (r.type === "box") { if (!r.brand) throw new Error(`${at}: a box needs its brand`); ensureBrand(r.brand); itemId = ensurePack(r.brand, r.perBox || 24).boxItemId; }
      else { if (!r.brand || !r.sizeMl) throw new Error(`${at}: finished goods need the brand and size`); if (!Number.isInteger(r.qty)) throw new Error(`${at}: finished goods are whole boxes`); itemId = ensureProduct(r.brand, r.sizeMl, r.perBox || 24, r.capType).itemId; batch = `OPEN-${v.date.replace(/-/g, "")}`; }
      if (r.qty <= 0) continue;
      if (items.get(itemId)?.tracking === "batch") batch ??= "OPENING";
      const ls = byPlant.get(r.plantId) ?? [];
      const same = ls.find((l) => l.itemId === itemId);
      if (same) same.qty = r3(same.qty + r.qty); else ls.push({ itemId, qty: r.qty, batchNo: batch });
      byPlant.set(r.plantId, ls);
    }
  } catch (e) { return { error: e instanceof Error ? e.message : "Couldn't import" }; }
  made = materials.list().length + products.list().length - before;
  let lines = 0;
  for (const [plantId, ls] of byPlant) {
    const m = recordMove({ kind: "opening", date: v.date, locationId: plantId, note: "Opening balances imported from Excel", lines: ls }, userId);
    if ("error" in m) return { error: m.error };
    lines += ls.length;
  }
  let sup = 0;
  for (const name of [...new Set(v.suppliers.map((s) => s.trim()).filter(Boolean))].slice(0, 100)) {
    if (vendors.findByName(name)) continue;
    const c = vendors.clean({ name });
    if ("error" in c) continue;
    vendors.create(c.v); sup++;
  }
  db.settings.set("bottling.importedAt", v.date);
  return { made, lines, suppliers: sup };
}

