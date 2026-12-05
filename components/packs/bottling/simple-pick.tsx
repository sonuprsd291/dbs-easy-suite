"use client";

import { SelectField } from "./select";
import { field, rulesFor, termsOf, up, type Meta } from "./shared";

/** What the production sheet calls a product: brand + size + cap type + whose box */
/** boxBrandId: another brand's box ("" = the brand's own box) */
export type Pick = { brandId: string; sizeMl: string; capType: string; houseBox: boolean; boxBrandId: string; perBox: string };
export const emptyPick: Pick = { brandId: "", sizeMl: "", capType: "", houseBox: false, boxBrandId: "", perBox: "" };
export const pickDone = (p: Pick) => !!(p.brandId && p.sizeMl && p.capType);
/** The request fields the server turns into a product (made the first time) */
export const pickBody = (p: Pick) => ({ productId: "", brandId: p.brandId, sizeMl: Number(p.sizeMl), capType: p.capType, houseBox: p.houseBox, boxBrandId: p.houseBox ? "" : p.boxBrandId, perBox: Number(p.perBox) || undefined });

/** The existing product for a pick, if it's been made before */
export function productOf(meta: Meta, p: Pick, plant: string) {
  const per = Number(p.perBox) || rulesFor(meta, plant).perBox;
  const mat = (id: string | null) => meta.materials.find((m) => m.itemId === id);
  return meta.products.find((x) => x.brandId === p.brandId && String(x.sizeMl) === p.sizeMl && x.perBox === per
    && mat(x.capItemId)?.capType?.toLowerCase() === p.capType.toLowerCase() && (mat(x.boxItemId)?.brandId ?? null) === (p.houseBox ? null : p.boxBrandId || p.brandId));
}
/** A product back into its pick (for editing) */
export function pickOf(meta: Meta, productId: string): Pick {
  const x = meta.products.find((p) => p.id === productId);
  if (!x) return emptyPick;
  const mat = (id: string | null) => meta.materials.find((m) => m.itemId === id);
  const bb = mat(x.boxItemId)?.brandId ?? null;
  return { brandId: x.brandId, sizeMl: String(x.sizeMl), capType: mat(x.capItemId)?.capType ?? "", houseBox: !bb, boxBrandId: bb && bb !== x.brandId ? bb : "", perBox: String(x.perBox) };
}

const L = ({ label, children }: { label: string; children: React.ReactNode }) => <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">{label}</span>{children}</label>;

export function PickFields({ meta, plant, value, onChange }: { meta: Meta; plant: string; value: Pick; onChange: (p: Pick) => void }) {
  const T = termsOf(meta), R = rulesFor(meta, plant);
  const set = (k: keyof Pick) => (v: string | boolean) => onChange({ ...value, [k]: v });
  return <>
    <L label="Brand"><SelectField className={`${field} h-11`} value={value.brandId} onChange={(e) => set("brandId")(e.target.value)}><option value="">Choose…</option>{meta.brands.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</SelectField></L>
    <L label="Size"><SelectField className={`${field} h-11`} value={value.sizeMl} onChange={(e) => set("sizeMl")(e.target.value)}><option value="">Choose…</option>{R.sizes.map((s) => <option key={s} value={s}>{s} {T.sizeUnit}</option>)}</SelectField></L>
    <L label={T.capType}><SelectField className={`${field} h-11`} value={value.capType} onChange={(e) => set("capType")(e.target.value)}><option value="">Choose…</option>{R.capTypes.map((c) => <option key={c}>{c}</option>)}</SelectField></L>
    {R.perBoxes.length > 1 && <L label={`${up(T.units)} per ${T.pack}`}><SelectField className={`${field} h-11`} value={value.perBox || String(R.perBox)} onChange={(e) => set("perBox")(e.target.value)}>{R.perBoxes.map((n) => <option key={n} value={n}>{n}</option>)}</SelectField></L>}
    <L label={R.perBoxes.length > 1 ? T.box : `${T.box} (${R.perBox} per ${T.pack})`}><SelectField className={`${field} h-11`} value={value.houseBox ? "house" : value.boxBrandId || "own"} onChange={(e) => onChange({ ...value, houseBox: e.target.value === "house", boxBrandId: ["own", "house"].includes(e.target.value) ? "" : e.target.value })}>
      <option value="own">Brand&apos;s own {T.box.toLowerCase()}</option><option value="house">House {T.box.toLowerCase()}</option>
      {meta.brands.filter((b) => b.active && b.id !== value.brandId).map((b) => <option key={b.id} value={b.id}>{b.name} {T.box.toLowerCase()}</option>)}</SelectField></L>
  </>;
}
