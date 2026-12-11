"use client";

import { AiHsnButton } from "@/components/ui/ai-box";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Boxes, Download, FileUp, Plus, X, Search } from "lucide-react";
import { EmptyState } from "@/components/ui/stat-card";
import { UNITS } from "@/lib/units";
import {
  Page, PageHead, StockChip, Toast, api, btnGhost, btnPrimary, card, downloadCsv, field, inr, qtyText, rupeesIn, toRupees, today, useInvMeta, useItems, useSuppliers,
  type Item, type Msg,
} from "./shared";
import { SelectField } from "@/components/ui/select-field";

type Filter = "all" | "low" | "out";
/** Rows drawn at a time: thousands of rows at once freeze the page */
const PAGE = 200;

export function ItemsList() {
  const router = useRouter();
  const sp = useSearchParams();
  const { meta } = useInvMeta();
  const { items, untracked, reload } = useItems();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>(sp.get("low") ? "low" : sp.get("out") ? "out" : "all");
  const [loc, setLoc] = useState("");
  const [cat, setCat] = useState("");
  const [panel, setPanel] = useState<"" | "new" | "import" | "track">(sp.get("new") ? "new" : sp.get("import") ? "import" : sp.get("track") ? "track" : "");
  const [msg, setMsg] = useState<Msg>(null);
  const [limit, setLimit] = useState(PAGE);
  const [lastView, setLastView] = useState("");
  const view = `${q}|${filter}|${loc}|${cat}`;
  if (view !== lastView) { setLastView(view); setLimit(PAGE); } // a new search or filter starts at the top again
  useEffect(() => { setFilter(sp.get("low") ? "low" : sp.get("out") ? "out" : "all"); if (sp.get("new")) setPanel("new"); }, [sp]);
  const manager = meta?.role === "manager";
  const cost = !!meta?.seesCost;

  const qtyOf = (i: Item) => (loc ? i.byLocation[loc] ?? 0 : i.qty);
  const shown = useMemo(() => (items ?? []).filter((i) => {
    const t = q.trim().toLowerCase();
    if (t && ![i.name, i.sku, i.barcode, i.hsn, i.category].some((x) => x?.toLowerCase().includes(t))) return false;
    if (cat && i.category !== cat) return false;
    const n = loc ? i.byLocation[loc] ?? 0 : i.qty;
    if (filter === "out" && n > 0) return false;
    if (filter === "low" && !(i.low || n <= 0)) return false;
    return true;
  }), [items, q, cat, loc, filter]);
  const counts = useMemo(() => ({ low: (items ?? []).filter((i) => i.low).length, out: (items ?? []).filter((i) => i.qty <= 0).length }), [items]);
  const value = shown.reduce((s, i) => s + Math.max(0, Math.round(qtyOf(i) * i.costRate)), 0);

  function exportCsv() {
    const locs = meta?.locations ?? [];
    downloadCsv(`stock-${today()}.csv`, [
      ["Item", "SKU", "Category", "HSN", "Unit", ...locs.map((l) => l.name), "Total", "Reorder level", "Selling price", ...(cost ? ["Cost", "Value"] : [])],
      ...shown.map((i) => [i.name, i.sku, i.category, i.hsn, i.unit, ...locs.map((l) => i.byLocation[l.id] ?? 0), i.qty, i.reorderLevel, (i.rate / 100).toFixed(2), ...(cost ? [(i.costRate / 100).toFixed(2), (i.value / 100).toFixed(2)] : [])]),
    ]);
  }

  return (
    <Page wide>
      <PageHead title="Items" sub="Everything you keep in stock. The same items show in Billing when you make a quote or invoice.">
        <button data-phone-hide className={btnGhost} onClick={exportCsv} disabled={!shown.length}><Download className="w-4 h-4" /> CSV</button>
        {manager && <button data-phone-hide className={btnGhost} onClick={() => setPanel(panel === "import" ? "" : "import")}><FileUp className="w-4 h-4" /> Import</button>}
        {manager && <button data-phone-action={panel === "new" ? undefined : "New item"} className={btnPrimary} onClick={() => setPanel(panel === "new" ? "" : "new")}>{panel === "new" ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />} {panel === "new" ? "Close" : "New item"}</button>}
      </PageHead>

      {manager && untracked > 0 && panel !== "track" && (
        <div className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/60 dark:bg-indigo-950/30 px-4 py-3 text-sm flex flex-wrap items-center gap-3">
          <span className="mr-auto">{untracked} item{untracked === 1 ? " from Billing isn't" : "s from Billing aren't"} tracked in stock yet.</span>
          <button className="text-indigo-600 font-medium hover:underline" onClick={() => setPanel("track")}>Choose which to track</button>
        </div>
      )}
      {panel === "new" && <section className={`${card} p-4 md:p-5`}><ItemForm onSaved={(it) => { router.push(`/inventory/items/${it.id}`); }} onCancel={() => setPanel("")} /></section>}
      {panel === "import" && <ImportPanel onDone={(text) => { setPanel(""); setMsg({ ok: true, text }); void reload(); }} onImported={() => void reload()} onCancel={() => setPanel("")} />}
      {panel === "track" && <TrackPanel onDone={(n) => { setPanel(""); setMsg({ ok: true, text: `Tracking ${n} more item${n === 1 ? "" : "s"}. Add their stock with Record stock → Stock count.` }); void reload(); }} onCancel={() => setPanel("")} />}

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex-1 min-w-[200px]"><span className="sr-only">Search items</span>
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input type="search" aria-label="Search items" className={`${field} search-input !py-2 pl-9 w-full`} placeholder="Search name, SKU, barcode or HSN" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        {(meta?.locations.length ?? 0) > 1 && (
          <SelectField aria-label="Location" className="rounded-lg border bg-background px-2.5 py-2 text-sm" value={loc} onChange={(e) => setLoc(e.target.value)}>
            <option value="">All locations</option>{meta!.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </SelectField>
        )}
        {(meta?.categories.length ?? 0) > 0 && (
          <SelectField aria-label="Category" className="rounded-lg border bg-background px-2.5 py-2 text-sm" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">All categories</option>{meta!.categories.map((c) => <option key={c}>{c}</option>)}
          </SelectField>
        )}
      </div>
      <div role="tablist" aria-label="Show" className="flex gap-1.5">
        {([["all", "All"], ["low", `Low${counts.low ? ` · ${counts.low}` : ""}`], ["out", `Out of stock${counts.out ? ` · ${counts.out}` : ""}`]] as [Filter, string][]).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={filter === id} onClick={() => setFilter(id)}
            className={`h-8 px-3 rounded-full border text-sm ${filter === id ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-muted"}`}>{label}</button>
        ))}
      </div>

      {items === null ? <div className="skeleton h-64 rounded-2xl" /> : shown.length === 0 ? (
        <div className={card}><EmptyState icon={Boxes} title={items.length ? "Nothing here" : "No items yet"} text={items.length ? "Try another search or filter." : "Add items you keep in stock, import them, or track the items you already use in Billing."} /></div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{shown.length} item{shown.length === 1 ? "" : "s"}{cost && value ? <> · <span className="text-foreground font-medium">{inr(value)}</span> at cost</> : null}</p>
          <ul className={`${card} divide-y`}>
            {shown.slice(0, limit).map((i) => {
              const n = qtyOf(i);
              return (
                <li key={i.id}><Link href={`/inventory/items/${i.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/30">
                  <span className="min-w-0 mr-auto">
                    <span className="block font-medium truncate">{i.name}</span>
                    <span className="block text-xs text-muted-foreground truncate">{[i.sku, i.category, i.reorderLevel ? `reorder at ${qtyText(i.reorderLevel)}` : null].filter(Boolean).join(" · ") || inr(i.rate)}</span>
                  </span>
                  {cost && <span className="hidden sm:block text-right text-sm tabular-nums text-muted-foreground w-28">{inr(Math.round(Math.max(0, n) * i.costRate))}</span>}
                  <StockChip it={{ ...i, qty: n, low: loc ? (i.reorderLevel > 0 ? n <= i.reorderLevel : n <= 0) : i.low }} />
                </Link></li>
              );
            })}
          </ul>
          {shown.length > limit && (
            <button className={`${btnGhost} w-full justify-center`} onClick={() => setLimit(limit + PAGE * 5)}>
              Show more ({shown.length - limit} not shown)
            </button>
          )}
        </>
      )}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function L({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return <label className={`block text-sm ${className}`}><span className="block text-xs font-medium text-muted-foreground mb-1">{label}</span>{children}</label>;
}

/** New item, or edit one. Opening stock (per location) only when creating. */
export function ItemForm({ initial, onSaved, onCancel }: { initial?: Item; onSaved: (it: Item) => void; onCancel?: () => void }) {
  const { meta, refresh } = useInvMeta();
  const cost = !!meta?.seesCost;
  const [f, setF] = useState({
    name: initial?.name ?? "", sku: initial?.sku ?? "", category: initial?.category ?? "", unit: initial?.unit ?? "nos", hsn: initial?.hsn ?? "",
    gstRate: String(initial?.gstRate ?? 18), rate: toRupees(initial?.rate ?? 0), costRate: toRupees(initial?.costRate ?? 0), reorderLevel: initial?.reorderLevel ? String(initial.reorderLevel) : "",
    barcode: initial?.barcode ?? "", description: initial?.description ?? "", trackStock: initial?.trackStock ?? true, supplierId: initial?.supplierId ?? "", tracking: initial?.tracking ?? "none",
  });
  const { suppliers } = useSuppliers();
  const [opening, setOpening] = useState<Record<string, string>>({});
  const [openingDate, setOpeningDate] = useState(today());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    const rate = rupeesIn(f.rate || "0"), costRate = rupeesIn(f.costRate || "0");
    if (Number.isNaN(rate) || Number.isNaN(costRate)) { setErr("Enter prices as numbers"); return; }
    setBusy(true);
    const body = { ...f, rate, ...(cost ? { costRate } : {}), gstRate: Number(f.gstRate), reorderLevel: Number(f.reorderLevel || 0),
      ...(initial || f.tracking !== "none" ? {} : { opening: Object.entries(opening).filter(([, v]) => Number(v) > 0).map(([locationId, v]) => ({ locationId, qty: Number(v) })), openingDate }) };
    const r = await api<Item>(initial ? `/api/inventory/items/${initial.id}` : "/api/inventory/items", { method: initial ? "PATCH" : "POST", body: JSON.stringify(body) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't save"); return; }
    if (f.category && !meta?.categories.includes(f.category)) void refresh();
    onSaved(r.data);
  }
  return (
    <form onSubmit={save} className="space-y-4">
      <h2 className="font-semibold">{initial ? "Edit item" : "New item"}</h2>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <L label="Name" className="sm:col-span-2"><input className={field} value={f.name} onChange={set("name")} required maxLength={200} autoFocus={!initial} placeholder="e.g. Laptop battery 6-cell" /></L>
        <L label="SKU / item code"><input className={field} value={f.sku} onChange={set("sku")} maxLength={60} /></L>
        <L label="Category"><input className={field} value={f.category} onChange={set("category")} maxLength={60} list="inv-cats" />
          <datalist id="inv-cats">{meta?.categories.map((c) => <option key={c} value={c} />)}</datalist></L>
        <L label="Unit"><SelectField className={field} value={f.unit} onChange={set("unit")}>{UNITS.map((u) => <option key={u}>{u}</option>)}</SelectField></L>
        <L label="HSN / SAC"><input className={field} value={f.hsn} onChange={set("hsn")} maxLength={20} inputMode="numeric" /></L>
        <L label="GST %"><SelectField className={field} value={f.gstRate} onChange={set("gstRate")}>{["0", "0.25", "3", "5", "12", "18", "28", "40"].map((g) => <option key={g}>{g}</option>)}</SelectField></L>
        <AiHsnButton className="sm:col-span-2 lg:col-span-4 -mt-1" name={f.name} onPick={(x) => setF((cur) => ({ ...cur, hsn: x.hsn, ...(x.gstRate != null && { gstRate: String(x.gstRate) }), ...(x.unit && !initial && { unit: x.unit }), ...(x.category && !cur.category && { category: x.category }) }))} />
        <L label="Barcode"><input className={field} value={f.barcode} onChange={set("barcode")} maxLength={60} placeholder="Scan or type" /></L>
        <L label="Selling price (₹, before GST)"><input className={field} value={f.rate} onChange={set("rate")} inputMode="decimal" placeholder="0" /></L>
        {cost && <L label="Cost price (₹)"><input className={field} value={f.costRate} onChange={set("costRate")} inputMode="decimal" placeholder="0" /></L>}
        <L label="Reorder level"><input className={field} value={f.reorderLevel} onChange={set("reorderLevel")} inputMode="decimal" placeholder="Tell me when stock falls to…" /></L>
        <L label="Numbers to track"><SelectField className={field} value={f.tracking} onChange={set("tracking")} disabled={!!initial && Math.abs(initial.qty) > 1e-9}
          title={initial && Math.abs(initial.qty) > 1e-9 ? "Can only change while the item has no stock" : undefined}>
          <option value="none">Quantity only</option><option value="serial">Serial number on each piece</option><option value="batch">Batch numbers with expiry</option></SelectField></L>
        <L label="Usual supplier"><SelectField className={field} value={f.supplierId} onChange={set("supplierId")}><option value="">None</option>{suppliers?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField></L>
      </div>
      <L label="Description (optional)"><textarea className={field} rows={2} value={f.description} onChange={set("description")} maxLength={500} /></L>
      {initial && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.trackStock} onChange={set("trackStock")} /> Track stock for this item <span className="text-muted-foreground">(off for services)</span></label>}
      {!initial && f.tracking !== "none" && <p className="text-sm text-muted-foreground">Add this item first, then book its stock with Record stock → Stock in, where you enter the {f.tracking === "serial" ? "serial numbers" : "batch numbers and expiry dates"}.</p>}
      {!initial && meta && f.tracking === "none" && (
        <fieldset className="rounded-xl border p-3 space-y-2">
          <legend className="px-1 text-sm font-medium">Opening stock <span className="font-normal text-muted-foreground">(optional)</span></legend>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {meta.locations.map((l) => (
              <L key={l.id} label={l.name}><input className={field} inputMode="decimal" value={opening[l.id] ?? ""} onChange={(e) => setOpening({ ...opening, [l.id]: e.target.value })} placeholder="0" /></L>
            ))}
            <L label="As on"><input type="date" className={field} value={openingDate} max={today()} onChange={(e) => setOpeningDate(e.target.value)} /></L>
          </div>
        </fieldset>
      )}
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <div className="flex gap-2">
        <button className={btnPrimary} disabled={busy}>{busy ? "Saving…" : initial ? "Save changes" : "Add item"}</button>
        {onCancel && <button type="button" className={btnGhost} onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

/** Pick Billing items to start tracking here */
function TrackPanel({ onDone, onCancel }: { onDone: (n: number) => void; onCancel: () => void }) {
  const { items } = useItems(true);
  const list = (items ?? []).filter((i) => !i.trackStock);
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  async function go(all: boolean) {
    setBusy(true);
    const r = await api<{ count: number }>("/api/inventory/items/track", { method: "POST", body: JSON.stringify(all ? { all: true } : { ids: sel }) });
    setBusy(false);
    if (r.ok) onDone(r.data.count);
  }
  return (
    <section className={`${card} p-4 md:p-5 space-y-3`}>
      <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold mr-auto">Track stock for Billing items</h2>
        <button className={btnGhost} onClick={onCancel}>Cancel</button>
        <button className={btnGhost} disabled={busy || !list.length} onClick={() => go(true)}>Track all {list.length}</button>
        <button className={btnPrimary} disabled={busy || !sel.length} onClick={() => go(false)}>Track {sel.length || ""} selected</button></div>
      <p className="text-sm text-muted-foreground">Leave services (repairs, visits, labour) untracked. Products you keep on a shelf should be tracked.</p>
      {items === null ? <div className="skeleton h-32 rounded-xl" /> : (
        <ul className="max-h-80 overflow-auto divide-y rounded-lg border">
          {list.map((i) => (
            <li key={i.id}><label className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-muted/40">
              <input type="checkbox" checked={sel.includes(i.id)} onChange={(e) => setSel(e.target.checked ? [...sel, i.id] : sel.filter((x) => x !== i.id))} />
              <span className="mr-auto truncate">{i.name}</span><span className="text-xs text-muted-foreground">{i.unit ?? ""} · {inr(i.rate)}</span>
            </label></li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ── Import from CSV ─────────────────────────────────────────────────────────

/** Small CSV parser: quotes, escaped quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = "", q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true; else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
const COLS: [string, RegExp][] = [
  ["name", /^(item( name)?|name|product|description of goods)$/i], ["sku", /^(sku|item code|code|part (no|number))\.?$/i], ["hsn", /^(hsn|sac|hsn\/sac|hsn code)$/i],
  ["unit", /^(unit|uom|uqc)$/i], ["category", /^(category|group|item group)$/i], ["rate", /^(selling price|sale price|price|rate|mrp)$/i],
  ["costRate", /^(cost|cost price|purchase price|buying price)$/i], ["gstRate", /^(gst|gst ?%|gst rate|tax ?%)$/i], ["reorderLevel", /^(reorder( level)?|min( stock)?|minimum)$/i],
  ["qty", /^(qty|quantity|stock|opening( stock| qty)?|in stock)$/i], ["barcode", /^(barcode|ean|upc)$/i],
];

function ImportPanel({ onDone, onCancel, onImported }: { onDone: (text: string) => void; onCancel: () => void; onImported: () => void }) {
  const { meta } = useInvMeta();
  const [rows, setRows] = useState<Record<string, string>[] | null>(null);
  const [mapped, setMapped] = useState<string[]>([]);
  const [loc, setLoc] = useState("");
  const [date, setDate] = useState(today());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => { if (meta && !loc) setLoc(meta.locations[0]?.id ?? ""); }, [meta, loc]);

  async function read(file: File) {
    setErr(""); setErrors([]);
    const all = parseCsv(await file.text());
    if (all.length < 2) { setErr("The file needs a header row and at least one item"); return; }
    const head = all[0].map((h) => COLS.find(([, re]) => re.test(h.trim()))?.[0] ?? "");
    if (!head.includes("name")) { setErr("Couldn't find a Name column. Download the template to see the columns."); return; }
    setMapped([...new Set(head.filter(Boolean))]);
    setRows(all.slice(1).map((r) => Object.fromEntries(head.map((k, i) => [k, (r[i] ?? "").trim()]).filter(([k]) => k))));
  }
  async function go() {
    if (!rows) return;
    const money = (v: string) => (v ? String(rupeesIn(v)) : "");
    setBusy(true); setErr("");
    const r = await api<{ created: number; updated: number; withStock: number; errors: string[] }>("/api/inventory/import", { method: "POST", body: JSON.stringify({
      locationId: loc, date, rows: rows.map((x) => ({ ...x, rate: money(x.rate ?? ""), costRate: money(x.costRate ?? ""), gstRate: (x.gstRate ?? "").replace("%", "") })),
    }) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't import"); return; }
    const text = `Imported: ${r.data.created} new, ${r.data.updated} updated${r.data.withStock ? `, opening stock for ${r.data.withStock}` : ""}.${r.data.errors.length ? ` ${r.data.errors.length} row(s) skipped:` : ""}`;
    if (r.data.errors.length) { setErrors(r.data.errors); setErr(text); setRows(null); onImported(); return; }
    onDone(text);
  }
  const template = () => downloadCsv("items-template.csv", [["Name", "SKU", "Category", "HSN", "Unit", "Selling price", "Cost price", "GST %", "Reorder level", "Opening qty", "Barcode"], ["Laptop battery 6-cell", "BAT-6C", "Batteries", "8507", "nos", "2500", "1600", "18", "5", "12", ""]]);
  return (
    <section className={`${card} p-4 md:p-5 space-y-3`}>
      <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold mr-auto">Import items from a spreadsheet</h2>
        <button className={btnGhost} onClick={template}><Download className="w-4 h-4" /> Template</button><button className={btnGhost} onClick={onCancel}>Cancel</button></div>
      <p className="text-sm text-muted-foreground">Save your sheet as CSV. Columns are matched by name (Name, SKU, Category, HSN, Unit, Selling price, Cost price, GST %, Reorder level, Opening qty, Barcode). An item with the same SKU, or the same name, is updated instead of added twice.</p>
      <input type="file" accept=".csv,text/csv" aria-label="CSV file" className="text-sm" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); }} />
      {rows && (
        <div className="space-y-3">
          <p className="text-sm">{rows.length} row{rows.length === 1 ? "" : "s"} · columns found: <span className="text-muted-foreground">{mapped.join(", ")}</span></p>
          {mapped.includes("qty") && meta && (
            <div className="flex flex-wrap gap-3">
              <label className="text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Opening stock goes to</span>
                <SelectField className="rounded-lg border bg-background px-2.5 py-2 text-sm" value={loc} onChange={(e) => setLoc(e.target.value)}>{meta.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</SelectField></label>
              <label className="text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">As on</span>
                <input type="date" className="rounded-lg border bg-background px-2.5 py-1.5 text-sm" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></label>
            </div>
          )}
          <button className={btnPrimary} disabled={busy} onClick={go}>{busy ? "Importing…" : `Import ${rows.length} item${rows.length === 1 ? "" : "s"}`}</button>
        </div>
      )}
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      {errors.length > 0 && <ul className="text-xs text-red-600 list-disc pl-5">{errors.map((x) => <li key={x}>{x}</li>)}</ul>}
    </section>
  );
}
