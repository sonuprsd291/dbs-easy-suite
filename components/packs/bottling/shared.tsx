"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/components/invoices/shared";
import { DEFAULT_TERMS, type Terms } from "@/lib/packs/bottling/terms";
import { SelectField } from "@/components/ui/select-field";
export { up, plural, sizeText, type Terms } from "@/lib/packs/bottling/terms";
/** The business's own words (bottle/box, pouch/carton…) */
export const termsOf = (meta: { settings?: { terms?: Terms } } | null | undefined): Terms => meta?.settings?.terms ?? DEFAULT_TERMS;

export { api, btnGhost, btnPrimary, field, fmtDate, Shell, Toast, useConfirm } from "@/components/invoices/shared";
export { Page, PageHead, card, downloadCsv, inr, qtyText, today, rupeesIn, toRupees } from "@/components/inventory/shared";

export type Role = "owner" | "head" | "supervisor" | "qc" | "store" | "dispatch" | "sales" | "procurement" | "accounts" | "auditor";
export type Brand = { id: string; name: string; party: string | null; kind: string; active: boolean };
export type Material = { itemId: string; kind: "sleeve" | "cap" | "box" | "other"; brandId: string | null; sizeMl: number | null; capType: string | null; clientSupplied: boolean; name: string; unit: string | null };
export type Pack = { id: string; name: string; perBox: number; boxItemId: string; boxName: string };
export type Product = { id: string; itemId: string; name: string; brandId: string; brandName: string; sizeMl: number; sleeveItemId: string | null; capItemId: string | null; packId: string; perBox: number; boxItemId: string; mrp: number; wastePct: number | null; extras: { itemId: string; qty: number; per: "unit" | "pack" }[] };
export type Plant = { id: string; name: string; code: string };
export type PlantRule = { sizes?: number[]; capTypes?: string[]; perBoxes?: number[]; wasteAlertPct?: number };
/** The rules one plant works to: its own where set, else the all-plants ones */
export function rulesFor(meta: Meta, plantId: string | null | undefined) {
  const s = meta.settings, o = (plantId && s.plantRules?.[plantId]) || {};
  const perBoxes = o.perBoxes?.length ? o.perBoxes : s.perBoxes?.length ? s.perBoxes : [s.perBox];
  return { sizes: o.sizes?.length ? o.sizes : s.sizes, capTypes: o.capTypes?.length ? o.capTypes : s.capTypes, perBoxes, perBox: perBoxes[0], wasteAlertPct: o.wasteAlertPct ?? s.wasteAlertPct };
}
export type Meta = {
  role: Role; prices: boolean; me: { id: string; name: string };
  can: { setup: boolean; order: boolean; grn: boolean; run: boolean; approve: boolean; qc: boolean; dispatch: boolean; invoice: boolean; purchase: boolean };
  sees: { orders: boolean; runs: boolean; dispatch: boolean; grn: boolean };
  settings: { preset: string; terms: Terms; qc: boolean; sizes: number[]; capTypes: string[]; wasteAlertPct: number; wasteAllowPct: number; backdateDays: number; editHours: number; batchPrefix: string; lots: boolean; simple: boolean; perBox: number; perBoxes: number[]; plantRules: Record<string, PlantRule> };
  plants: Plant[]; allPlants?: Plant[]; brands: Brand[]; materials: Material[]; packs: Pack[]; products: Product[]; suppliers: { id: string; name: string }[]; clients: string[];
  users?: { id: string; name: string; plants: string[] }[];
};
export const ROLE_LABEL: Record<Role, string> = { owner: "Owner", head: "Plant head", supervisor: "Production supervisor", qc: "Quality control", store: "Store keeper", dispatch: "Dispatch", sales: "Sales", procurement: "Procurement", accounts: "Accounts", auditor: "Auditor" };

let cache: Meta | null = null;
const listeners = new Set<(m: Meta | null) => void>();
async function load(force = false) {
  if (cache && !force) return cache;
  const r = await api<Meta>("/api/bottling/meta");
  cache = r.ok ? r.data : null; listeners.forEach((f) => f(cache)); return cache;
}
export function usePlantMeta() {
  const [m, setM] = useState<Meta | null>(cache);
  useEffect(() => { listeners.add(setM); void load().then(setM); return () => { listeners.delete(setM); }; }, []);
  return { meta: m, refresh: useCallback(() => load(true), []) };
}

/** Choose the plant (hidden when there's only one) */
export function usePlant(meta: Meta | null) {
  const [plant, setPlant] = useState("");
  useEffect(() => { if (meta && !plant) setPlant(meta.plants[0]?.id ?? ""); }, [meta, plant]);
  return [plant, setPlant] as const;
}
export function PlantSelect({ meta, value, onChange, all }: { meta: Meta; value: string; onChange: (v: string) => void; all?: boolean }) {
  if (meta.plants.length < 2 && !all) return null;
  if (meta.plants.length < 2) return null;
  return (
    <SelectField aria-label="Plant" className="rounded-lg border bg-background px-2.5 py-2 text-sm" value={value} onChange={(e) => onChange(e.target.value)}>
      {all && <option value="">All plants</option>}{meta.plants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </SelectField>
  );
}

/** Big, phone-friendly number field: digits only */
export function NumField({ label, value, onChange, hint, auto, disabled }: { label: string; value: string; onChange: (v: string) => void; hint?: React.ReactNode; auto?: boolean; disabled?: boolean }) {
  return (
    <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">{label}</span>
      <input inputMode="numeric" pattern="[0-9]*" aria-label={label} disabled={disabled} className={`w-full h-11 rounded-lg border bg-background px-3 text-base tabular-nums ${auto ? "bg-muted/40" : ""}`}
        value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, ""))} />
      {hint && <span className="block text-[11px] text-muted-foreground mt-0.5">{hint}</span>}
    </label>
  );
}

export const ORDER_STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: "Draft", cls: "bg-muted text-muted-foreground" },
  confirmed: { label: "Confirmed · material short", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  ready: { label: "Material ready", cls: "bg-teal-500/10 text-teal-700 dark:text-teal-300" },
  production: { label: "In production", cls: "bg-blue-500/10 text-blue-700 dark:text-blue-400" },
  packed: { label: "Packed", cls: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300" },
  part_dispatched: { label: "Partly dispatched", cls: "bg-violet-500/10 text-violet-700 dark:text-violet-300" },
  dispatched: { label: "Dispatched", cls: "bg-green-500/10 text-green-700 dark:text-green-400" },
  closed: { label: "Closed", cls: "bg-slate-500/10 text-slate-600 dark:text-slate-300" },
  cancelled: { label: "Cancelled", cls: "bg-muted text-muted-foreground line-through" },
};
export const Chip = ({ s, map = ORDER_STATUS }: { s: string; map?: Record<string, { label: string; cls: string }> }) => (
  <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${map[s]?.cls ?? "bg-muted"}`}>{map[s]?.label ?? s}</span>
);
export const BADGE: Record<string, { label: string; cls: string }> = {
  negative: { label: "Negative – action", cls: "bg-red-600 text-white" }, out: { label: "Out of stock", cls: "bg-red-500/15 text-red-700 dark:text-red-400" },
  deficit: { label: "Deficit", cls: "bg-orange-500/15 text-orange-700 dark:text-orange-400" }, low: { label: "Low", cls: "bg-yellow-400/20 text-yellow-800 dark:text-yellow-300" },
  ok: { label: "OK", cls: "bg-green-500/10 text-green-700 dark:text-green-400" },
};
export const RUN_STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: "Waiting for approval", cls: "bg-violet-500/10 text-violet-700 dark:text-violet-300" }, approved: { label: "Approved", cls: "bg-green-500/10 text-green-700 dark:text-green-400" },
  reversed: { label: "Reversed", cls: "bg-muted text-muted-foreground line-through" }, discarded: { label: "Discarded", cls: "bg-muted text-muted-foreground line-through" },
};

export function NoAccess({ text = "Your plant role doesn't open this page." }: { text?: string }) {
  return <div className="p-8 text-sm text-muted-foreground">{text} <Link href="/inventory/plant" className="text-indigo-600 hover:underline">Plant dashboard</Link></div>;
}
