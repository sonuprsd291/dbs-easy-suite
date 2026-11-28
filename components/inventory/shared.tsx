"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { formatINR } from "@/lib/gst";
import { api } from "@/components/invoices/shared";

export { api, btnGhost, btnPrimary, field, fmtDate, Shell, Toast, useConfirm } from "@/components/invoices/shared";

export type Role = "manager" | "staff" | "viewer";
export type Location = { id: string; name: string; address: string | null; branchId: string | null; isDefault: boolean; active: boolean };
export type Item = {
  id: string; name: string; description: string | null; sku: string | null; hsn: string | null; unit: string | null; category: string | null; barcode: string | null;
  rate: number; costRate: number; gstRate: number; reorderLevel: number; trackStock: boolean; active: boolean; supplierId: string | null;
  qty: number; value: number; byLocation: Record<string, number>; low: boolean;
};
export type Move = {
  id: string; groupId: string; number: number; date: string; kind: string; itemId: string; itemName: string; unit: string | null; locationId: string; locationName: string;
  qty: number; balance: number; costRate: number; refType: string | null; refId: string | null; note: string | null; userId: string | null; userName: string | null; reversedBy: string | null; createdAt: string;
};
export type Meta = {
  role: Role; seesCost: boolean; canBill: boolean; locations: Location[]; categories: string[];
  settings: { allowNegative: boolean; lowAlerts: boolean; poTerms: string }; branches: { id: string; name: string }[] | null;
};
export type Msg = { ok: boolean; text: string; link?: string } | null;

let cache: Meta | null = null;
let inflight: Promise<Meta | null> | null = null;
const listeners = new Set<(m: Meta | null) => void>();
function loadMeta(force = false): Promise<Meta | null> {
  if (cache && !force) return Promise.resolve(cache);
  if (!inflight || force) inflight = api<Meta>("/api/inventory/meta").then((r) => { cache = r.ok ? r.data : null; inflight = null; listeners.forEach((f) => f(cache)); return cache; });
  return inflight;
}
/** Role, locations and settings for every Inventory screen (fetched once, refreshed after a change). */
export function useInvMeta() {
  const [m, setM] = useState<Meta | null>(cache);
  useEffect(() => { listeners.add(setM); loadMeta().then(setM); return () => { listeners.delete(setM); }; }, []);
  const refresh = useCallback(() => loadMeta(true), []);
  return { meta: m, refresh };
}

/** Items list, shared by the pickers on one page */
export function useItems(all = false) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [untracked, setUntracked] = useState(0);
  const load = useCallback(() => api<{ items: Item[]; untracked: number }>(`/api/inventory/items${all ? "?all=1" : ""}`).then((r) => { setItems(r.ok ? r.data.items : []); setUntracked(r.ok ? r.data.untracked : 0); }), [all]);
  useEffect(() => { void load(); }, [load]);
  return { items, untracked, reload: load };
}

export const inr = (p: number, decimals = false) => formatINR(p, { decimals });
export const qtyText = (n: number) => (Math.round(n * 1000) / 1000).toLocaleString("en-IN", { maximumFractionDigits: 3 });
export const withUnit = (n: number, unit: string | null) => `${qtyText(n)}${unit ? ` ${unit}` : ""}`;
export const rupeesIn = (v: string) => { const n = Number(String(v).replace(/[₹,\s]/g, "")); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
export const toRupees = (p: number) => (p ? (p / 100).toString() : "");
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export const KIND: Record<string, { label: string; cls: string }> = {
  opening: { label: "Opening", cls: "bg-slate-500/10 text-slate-600 dark:text-slate-300" },
  in: { label: "Stock in", cls: "bg-green-500/10 text-green-700 dark:text-green-400" },
  purchase: { label: "Received", cls: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" },
  out: { label: "Stock out", cls: "bg-orange-500/10 text-orange-700 dark:text-orange-400" },
  adjust: { label: "Count", cls: "bg-violet-500/10 text-violet-700 dark:text-violet-400" },
  transfer: { label: "Transfer", cls: "bg-blue-500/10 text-blue-700 dark:text-blue-400" },
  reversal: { label: "Undo", cls: "bg-muted text-muted-foreground" },
};
export function KindChip({ kind }: { kind: string }) {
  const k = KIND[kind] ?? { label: kind, cls: "bg-muted text-muted-foreground" };
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${k.cls}`}>{k.label}</span>;
}

/** Stock level as a chip: out (red), low (amber), fine (plain) */
export function StockChip({ it }: { it: Pick<Item, "qty" | "unit" | "low" | "reorderLevel"> }) {
  const cls = it.qty <= 0 ? "bg-red-500/10 text-red-700 dark:text-red-400" : it.low ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-muted text-foreground";
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums whitespace-nowrap ${cls}`}>{withUnit(it.qty, it.unit)}</span>;
}

export const card = "rounded-2xl border bg-card";
export function PageHead({ title, sub, children }: { title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="mr-auto min-w-0"><h1 className="text-2xl font-bold">{title}</h1>{sub && <p className="text-sm text-muted-foreground">{sub}</p>}</div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
export const Page = ({ children, wide }: { children: React.ReactNode; wide?: boolean }) => (
  <div className="page flex-1 overflow-y-auto"><div className={`${wide ? "max-w-6xl" : "max-w-5xl"} mx-auto w-full p-4 md:p-8 space-y-5 pb-28 lg:pb-8`}>{children}</div></div>
);
export const Loading = () => <Page><div className="skeleton h-64 rounded-2xl" /></Page>;

/**
 * Find an item by typing its name, SKU or barcode. A barcode scanner (types the code then Enter) picks the exact match straight away.
 */
export function ItemPicker({ items, onPick, exclude = [], placeholder = "Search or scan an item", autoFocus, locationId }: {
  items: Item[]; onPick: (it: Item) => void; exclude?: string[]; placeholder?: string; autoFocus?: boolean; locationId?: string;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    const pool = items.filter((i) => !exclude.includes(i.id));
    if (!t) return pool.slice(0, 8);
    return pool.filter((i) => [i.name, i.sku, i.barcode, i.category, i.hsn].some((x) => x?.toLowerCase().includes(t))).slice(0, 8);
  }, [q, items, exclude]);
  useEffect(() => {
    const f = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", f);
    return () => document.removeEventListener("mousedown", f);
  }, []);
  const pick = (it: Item) => { onPick(it); setQ(""); setHi(0); setOpen(false); };
  function key(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, matches.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === "Enter") {
      e.preventDefault();
      const t = q.trim().toLowerCase();
      const exact = t && items.find((i) => !exclude.includes(i.id) && (i.barcode?.toLowerCase() === t || i.sku?.toLowerCase() === t));
      const it = exact || matches[hi];
      if (it) pick(it);
    } else if (e.key === "Escape") setOpen(false);
  }
  return (
    <div ref={box} className="relative">
      <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
      <input role="combobox" aria-expanded={open} aria-controls="item-picker-list" aria-label={placeholder} autoFocus={autoFocus}
        className="w-full rounded-lg border bg-background pl-9 pr-8 py-2 text-sm" placeholder={placeholder} value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setHi(0); }} onFocus={() => setOpen(true)} onKeyDown={key} />
      {q && <button type="button" aria-label="Clear" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground" onClick={() => setQ("")}><X className="w-3.5 h-3.5" /></button>}
      {open && (
        <ul id="item-picker-list" role="listbox" className="absolute z-30 mt-1 w-full max-h-72 overflow-auto rounded-xl border bg-popover shadow-lg text-sm">
          {matches.length === 0 ? <li className="px-3 py-2 text-muted-foreground">{items.length ? "No item matches" : "No items yet"}</li> : matches.map((it, i) => (
            <li key={it.id} role="option" aria-selected={i === hi}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(it)} onMouseEnter={() => setHi(i)}
                className={`w-full flex items-center gap-2 px-3 py-2 text-left ${i === hi ? "bg-muted" : ""}`}>
                <span className="min-w-0 mr-auto"><span className="block truncate font-medium">{it.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{[it.sku, it.category].filter(Boolean).join(" · ") || " "}</span></span>
                <span className="text-xs tabular-nums text-muted-foreground whitespace-nowrap">{withUnit(locationId ? it.byLocation[locationId] ?? 0 : it.qty, it.unit)}{locationId ? " here" : ""}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function LocationSelect({ value, onChange, locations, label, exclude, className = "" }: { value: string; onChange: (id: string) => void; locations: Location[]; label: string; exclude?: string; className?: string }) {
  return (
    <label className={`block text-sm ${className}`}><span className="block text-xs font-medium text-muted-foreground mb-1">{label}</span>
      <select className="w-full rounded-lg border bg-background px-2.5 py-2 text-sm" value={value} onChange={(e) => onChange(e.target.value)}>
        {locations.filter((l) => l.id !== exclude).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      </select>
    </label>
  );
}

export function MoveRef({ m }: { m: Pick<Move, "groupId" | "number"> }) {
  return <Link href={`/inventory/history?group=${m.groupId}`} className="font-medium hover:underline tabular-nums">#{m.number}</Link>;
}

/** Save rows as a CSV file. Formula-looking cells are neutralised. */
export function downloadCsv(name: string, rows: (string | number | null | undefined)[][]) {
  const cell = (v: unknown) => { let s = v === null || v === undefined ? "" : String(v); if (/^[=+\-@]/.test(s) && !/^-?\d/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob(["﻿" + rows.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export type Supplier = { id: string; name: string; gstin: string | null; phone: string | null; email: string | null; address: string | null; state: string | null; openOrders: number };
export type POStatus = "draft" | "ordered" | "partial" | "received" | "cancelled" | "closed";
export type POLine = { id: string; itemId: string; name: string; unit: string | null; qty: number; rate: number; gstRate: number; received: number; billed: number };
export type PO = {
  id: string; number: number; ref: string; vendorId: string; vendorName: string; vendorGstin: string | null; date: string; expectedDate: string | null; locationId: string; locationName: string;
  status: POStatus; notes: string | null; billIds: string[]; lines: POLine[]; subtotal: number; tax: number; total: number; receivedValue: number; toBill: number; overdue: boolean; createdAt: string;
};
export const PO_STATUS: Record<POStatus, { label: string; cls: string }> = {
  draft: { label: "Draft", cls: "bg-muted text-muted-foreground" },
  ordered: { label: "Ordered", cls: "bg-blue-500/10 text-blue-700 dark:text-blue-400" },
  partial: { label: "Part received", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  received: { label: "Received", cls: "bg-green-500/10 text-green-700 dark:text-green-400" },
  cancelled: { label: "Cancelled", cls: "bg-muted text-muted-foreground line-through" },
  closed: { label: "Closed", cls: "bg-slate-500/10 text-slate-600 dark:text-slate-300" },
};
export function POChip({ po }: { po: Pick<PO, "status" | "overdue"> }) {
  const s = PO_STATUS[po.status];
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${po.overdue ? "bg-red-500/10 text-red-700 dark:text-red-400" : s.cls}`}>{po.overdue ? "Late" : s.label}</span>;
}

/** Suppliers list (the Accounts vendor list), shared on a page */
export function useSuppliers() {
  const [list, setList] = useState<Supplier[] | null>(null);
  const load = useCallback(() => api<{ suppliers: Supplier[] }>("/api/inventory/suppliers").then((r) => setList(r.ok ? r.data.suppliers : [])), []);
  useEffect(() => { void load(); }, [load]);
  return { suppliers: list, reload: load };
}
