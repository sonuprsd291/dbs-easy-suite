/** Simple mode: the plant works the way its production sheet does. Nobody sets up materials, pack formats or products:
 *  they are made the first time a brand + size + cap type + box is used, and reused after that. */
import db from "@/lib/db";
import { brands, materials, packs, plantSettings, products, type Material, type Product } from "./db";

/** Simple mode is on unless the owner turned on the advanced options */
export const isSimple = () => plantSettings().simple;
/** Bottles per box in simple mode (one size of carton for everything) */
export const perBoxSetting = () => plantSettings().perBox;

const sizeOk = (ml: number) => Number.isInteger(ml) && ml > 0 && ml < 100000;
function addSize(ml: number) { const s = plantSettings().sizes; if (!s.includes(ml)) db.settings.set("bottling.sizes", JSON.stringify([...s, ml].sort((a, b) => a - b))); }
function capTypeOf(c: string) {
  const s = plantSettings().capTypes; const hit = s.find((x) => x.toLowerCase() === c.trim().toLowerCase());
  if (hit) return hit;
  db.settings.set("bottling.capTypes", JSON.stringify([...s, c.trim()]));
  return c.trim();
}

export function sleeveFor(brandId: string, ml: number): Material | string {
  if (!brands.get(brandId)) return "Choose the brand";
  if (!sizeOk(ml)) return "Choose the size";
  addSize(ml);
  return materials.list().find((m) => m.kind === "sleeve" && !m.clientSupplied && m.brandId === brandId && m.sizeMl === ml) ?? materials.create({ kind: "sleeve", brandId, sizeMl: ml });
}
export function capFor(capType: string): Material | string {
  if (!capType.trim()) return `Choose the ${plantSettings().terms.capType.toLowerCase()}`;
  const type = capTypeOf(capType.slice(0, 60));
  return materials.list().find((m) => m.kind === "cap" && !m.clientSupplied && m.capType?.toLowerCase() === type.toLowerCase()) ?? materials.create({ kind: "cap", capType: type });
}
/** The brand's own printed box for that size, or the house (plain) box for that size when boxBrandId is empty */
export function boxFor(boxBrandId: string | null, ml: number): Material | string {
  if (!sizeOk(ml)) return "Choose the size";
  const brand = boxBrandId ? brands.get(boxBrandId) : null;
  if (boxBrandId && !brand) return "Choose whose box";
  addSize(ml);
  const t = plantSettings().terms;
  return materials.list().find((m) => m.kind === "box" && !m.clientSupplied && (m.brandId ?? null) === (brand?.id ?? null) && m.sizeMl === ml)
    ?? (brand ? materials.create({ kind: "box", brandId: brand.id, sizeMl: ml }) : materials.create({ kind: "box", sizeMl: ml, name: `${t.box} – House – ${ml} ${t.sizeUnit}` }));
}
function packFor(boxItemId: string, boxName: string) {
  const n = perBoxSetting();
  return packs.list().find((p) => p.boxItemId === boxItemId && p.perBox === n) ?? packs.create({ name: `${n}/${plantSettings().terms.pack} ${boxName}`.slice(0, 80), perBox: n, boxItemId });
}

/** brand + size + cap type + box (own or house) → the product, made the first time */
export function productFor(v: { brandId: string; sizeMl: number; capType: string; houseBox: boolean }): Product | string {
  const brand = brands.get(v.brandId);
  if (!brand) return "Choose the brand";
  const sleeve = sleeveFor(brand.id, v.sizeMl); if (typeof sleeve === "string") return sleeve;
  const cap = capFor(v.capType); if (typeof cap === "string") return cap;
  const box = boxFor(v.houseBox ? null : brand.id, v.sizeMl); if (typeof box === "string") return box;
  const hit = products.list().find((p) => p.brandId === brand.id && p.sizeMl === v.sizeMl && p.capItemId === cap.itemId && p.boxItemId === box.itemId && p.perBox === perBoxSetting());
  if (hit) return hit;
  const pk = packFor(box.itemId, v.houseBox ? "House" : brand.name); if (typeof pk === "string") return pk;
  const t = plantSettings().terms;
  return products.create({ brandId: brand.id, sizeMl: v.sizeMl, packId: pk.id, sleeveItemId: sleeve.itemId, capItemId: cap.itemId,
    name: `${brand.name} ${v.sizeMl} ${t.sizeUnit} · ${cap.capType} · ${v.houseBox ? `house ${t.box.toLowerCase()}` : `own ${t.box.toLowerCase()}`}` });
}

/** If the request names brand/size/cap/box instead of a product, find or make the product and return its id */
export function productIdFrom(b: Record<string, unknown>): string | { error: string } | null {
  if (b.productId || !b.brandId) return null;
  const p = productFor({ brandId: String(b.brandId), sizeMl: Number(b.sizeMl), capType: typeof b.capType === "string" ? b.capType : "", houseBox: !!b.houseBox });
  return typeof p === "string" ? { error: p } : p.id;
}

/** A goods-inward line given as { type: sleeve|cap|box, brandId, sizeMl, capType, houseBox } → its material's item id */
export function materialIdFrom(l: Record<string, unknown>): string | { error: string } | null {
  if (l.itemId || !l.type) return null;
  const ml = Number(l.sizeMl);
  const m = l.type === "sleeve" ? sleeveFor(String(l.brandId ?? ""), ml) : l.type === "cap" ? capFor(typeof l.capType === "string" ? l.capType : "") : l.type === "box" ? boxFor(l.houseBox ? null : String(l.brandId ?? "") || null, ml) : "Choose what came in";
  return typeof m === "string" ? { error: m } : m.itemId;
}
