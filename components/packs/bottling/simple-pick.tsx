"use client";

import { SelectField } from "@/components/ui/select-field";
import { field, termsOf, type Meta } from "./shared";

/** What the production sheet calls a product: brand + size + cap type + whose box */
export type Pick = { brandId: string; sizeMl: string; capType: string; houseBox: boolean };
export const emptyPick: Pick = { brandId: "", sizeMl: "", capType: "", houseBox: false };
export const pickDone = (p: Pick) => !!(p.brandId && p.sizeMl && p.capType);
/** The request fields the server turns into a product (made the first time) */
export const pickBody = (p: Pick) => ({ productId: "", brandId: p.brandId, sizeMl: Number(p.sizeMl), capType: p.capType, houseBox: p.houseBox });

/** The existing product for a pick, if it's been made before */
export function productOf(meta: Meta, p: Pick) {
  const mat = (id: string | null) => meta.materials.find((m) => m.itemId === id);
  return meta.products.find((x) => x.brandId === p.brandId && String(x.sizeMl) === p.sizeMl && x.perBox === meta.settings.perBox
    && mat(x.capItemId)?.capType?.toLowerCase() === p.capType.toLowerCase() && (mat(x.boxItemId)?.brandId ?? null) === (p.houseBox ? null : p.brandId));
}
/** A product back into its pick (for editing) */
export function pickOf(meta: Meta, productId: string): Pick {
  const x = meta.products.find((p) => p.id === productId);
  if (!x) return emptyPick;
  const mat = (id: string | null) => meta.materials.find((m) => m.itemId === id);
  return { brandId: x.brandId, sizeMl: String(x.sizeMl), capType: mat(x.capItemId)?.capType ?? "", houseBox: !mat(x.boxItemId)?.brandId };
}

const L = ({ label, children }: { label: string; children: React.ReactNode }) => <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">{label}</span>{children}</label>;

export function PickFields({ meta, value, onChange }: { meta: Meta; value: Pick; onChange: (p: Pick) => void }) {
  const T = termsOf(meta);
  const set = (k: keyof Pick) => (v: string | boolean) => onChange({ ...value, [k]: v });
  return <>
    <L label="Brand"><SelectField className={`${field} h-11`} value={value.brandId} onChange={(e) => set("brandId")(e.target.value)}><option value="">Choose…</option>{meta.brands.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</SelectField></L>
    <L label="Size"><SelectField className={`${field} h-11`} value={value.sizeMl} onChange={(e) => set("sizeMl")(e.target.value)}><option value="">Choose…</option>{meta.settings.sizes.map((s) => <option key={s} value={s}>{s} {T.sizeUnit}</option>)}</SelectField></L>
    <L label={T.capType}><SelectField className={`${field} h-11`} value={value.capType} onChange={(e) => set("capType")(e.target.value)}><option value="">Choose…</option>{meta.settings.capTypes.map((c) => <option key={c}>{c}</option>)}</SelectField></L>
    <L label={`${T.box} (${meta.settings.perBox} per ${T.pack})`}><SelectField className={`${field} h-11`} value={value.houseBox ? "house" : "own"} onChange={(e) => set("houseBox")(e.target.value === "house")}><option value="own">Brand&apos;s own {T.box.toLowerCase()}</option><option value="house">House {T.box.toLowerCase()}</option></SelectField></L>
  </>;
}
