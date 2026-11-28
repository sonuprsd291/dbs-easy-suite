"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, CheckCircle2, ClipboardCheck, ListPlus, Trash2 } from "lucide-react";
import { ItemPicker, LocationSelect, Page, PageHead, api, btnGhost, btnPrimary, card, field, qtyText, rupeesIn, toRupees, today, useInvMeta, useItems, withUnit, type Item } from "./shared";

type Kind = "in" | "out" | "transfer" | "adjust";
type Line = { item: Item; qty: string; cost: string };

const TABS: { id: Kind; label: string; icon: typeof ArrowDownToLine; tone: string; hint: string; managerOnly?: boolean }[] = [
  { id: "in", label: "Stock in", icon: ArrowDownToLine, tone: "text-green-600", hint: "Goods arrived: from a supplier, returned by a customer, made in-house." },
  { id: "out", label: "Stock out", icon: ArrowUpFromLine, tone: "text-orange-600", hint: "Goods left: sold over the counter, used, damaged or given away." },
  { id: "transfer", label: "Transfer", icon: ArrowLeftRight, tone: "text-blue-600", hint: "Move stock from one location to another." },
  { id: "adjust", label: "Stock count", icon: ClipboardCheck, tone: "text-violet-600", hint: "Enter what you actually counted. The difference is booked; items you leave blank don't change.", managerOnly: true },
];

export function RecordStock() {
  const sp = useSearchParams();
  const { meta } = useInvMeta();
  const { items, reload } = useItems();
  const manager = meta?.role === "manager";
  const [kind, setKind] = useState<Kind>(() => (["in", "out", "transfer", "adjust"].includes(sp.get("type") ?? "") ? (sp.get("type") as Kind) : "in"));
  const [loc, setLoc] = useState("");
  const [to, setTo] = useState("");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{ number: number; groupId: string; low: number } | null>(null);
  const seeded = useRef(false);
  const qtyRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const focusNext = useRef<string | null>(null);

  useEffect(() => {
    if (!meta || loc) return;
    setLoc(meta.locations[0]?.id ?? "");
    setTo(meta.locations[1]?.id ?? "");
  }, [meta, loc]);
  // Opened from an item page: start with that item
  useEffect(() => {
    if (seeded.current || !items) return;
    seeded.current = true;
    const it = items.find((i) => i.id === sp.get("item"));
    if (it) { setLines([{ item: it, qty: "", cost: toRupees(it.costRate) }]); focusNext.current = it.id; }
  }, [items, sp]);
  useEffect(() => { if (focusNext.current) { qtyRefs.current[focusNext.current]?.focus(); focusNext.current = null; } });
  useEffect(() => { if (kind === "adjust" && meta && !manager) setKind("in"); }, [kind, meta, manager]);

  const here = (it: Item) => it.byLocation[loc] ?? 0;
  const add = (it: Item) => {
    if (lines.some((l) => l.item.id === it.id)) { qtyRefs.current[it.id]?.focus(); return; }
    setLines([...lines, { item: it, qty: "", cost: toRupees(it.costRate) }]); focusNext.current = it.id; setDone(null);
  };
  const addAll = () => {
    const have = new Set(lines.map((l) => l.item.id));
    setLines([...lines, ...(items ?? []).filter((i) => !have.has(i.id)).map((i) => ({ item: i, qty: "", cost: "" }))]);
  };
  const upd = (id: string, k: "qty" | "cost", v: string) => setLines(lines.map((l) => (l.item.id === id ? { ...l, [k]: v } : l)));
  const filled = lines.filter((l) => l.qty.trim() !== "");
  const tab = TABS.find((t) => t.id === kind)!;
  const short = useMemo(() => (kind === "out" || kind === "transfer") && !meta?.settings.allowNegative
    ? filled.filter((l) => Number(l.qty) > here(l.item) + 1e-9) : [], [kind, filled, meta, loc]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    setErr("");
    const bad = filled.find((l) => !Number.isFinite(Number(l.qty)) || Number(l.qty) < 0 || (kind !== "adjust" && Number(l.qty) === 0));
    if (bad) { setErr(`Check the quantity for ${bad.item.name}`); return; }
    if (!filled.length) { setErr(kind === "adjust" ? "Enter the counted quantity for at least one item" : "Add at least one item with a quantity"); return; }
    setBusy(true);
    const r = await api<{ number: number; groupId: string; low: number }>("/api/inventory/moves", { method: "POST", body: JSON.stringify({
      kind, date, locationId: loc, toLocationId: kind === "transfer" ? to : null, note,
      lines: filled.map((l) => ({ itemId: l.item.id, qty: Number(l.qty), ...(kind === "in" && manager && l.cost.trim() !== "" ? { costRate: rupeesIn(l.cost) } : {}) })),
    }) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't save"); return; }
    setDone(r.data); setLines([]); setNote(""); void reload();
  }

  if (!meta) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  if (meta.role === "viewer") return <Page><p className="text-sm text-muted-foreground">You have view-only access to Inventory.</p></Page>;
  const tabs = TABS.filter((t) => !t.managerOnly || manager).filter((t) => t.id !== "transfer" || meta.locations.length > 1);

  return (
    <Page>
      <PageHead title="Record stock" sub={tab.hint} />
      <div role="tablist" aria-label="What happened" className="grid grid-cols-2 sm:flex gap-2">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={kind === t.id} onClick={() => { setKind(t.id); setErr(""); setDone(null); }}
            className={`inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl border text-sm font-medium ${kind === t.id ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-muted"}`}>
            <t.icon className={`w-4 h-4 ${kind === t.id ? "" : t.tone}`} /> {t.label}
          </button>
        ))}
      </div>

      {done && (
        <div role="status" className="rounded-xl border border-green-500/40 bg-green-50 dark:bg-green-950/30 px-4 py-3 text-sm flex flex-wrap items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-green-600" /><span className="mr-auto">Saved as #{done.number}.{done.low ? ` ${done.low} item${done.low === 1 ? " is" : "s are"} now low on stock.` : ""}</span>
          <Link href={`/inventory/history?group=${done.groupId}`} className="text-indigo-600 hover:underline">View</Link>
        </div>
      )}

      <section className={`${card} p-4 md:p-5 space-y-4`}>
        <div className="grid sm:grid-cols-3 gap-3">
          <LocationSelect label={kind === "transfer" ? "From" : kind === "in" ? "Into" : kind === "out" ? "From" : "Location counted"} value={loc} onChange={setLoc} locations={meta.locations} />
          {kind === "transfer" && <LocationSelect label="To" value={to} onChange={setTo} locations={meta.locations} exclude={loc} />}
          <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Date</span>
            <input type="date" className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-sm" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></label>
        </div>

        <div className="flex flex-wrap gap-2 items-start">
          <div className="flex-1 min-w-[220px]">{items && <ItemPicker items={items} onPick={add} exclude={lines.map((l) => l.item.id)} locationId={loc} autoFocus={!sp.get("item")} />}</div>
          {kind === "adjust" && <button type="button" className={btnGhost} onClick={addAll} disabled={!items?.length}><ListPlus className="w-4 h-4" /> Count every item</button>}
        </div>

        {lines.length > 0 && (
          <ul className="divide-y rounded-xl border">
            {lines.map((l) => {
              const cur = here(l.item);
              const diff = kind === "adjust" && l.qty.trim() !== "" ? Number(l.qty) - cur : null;
              return (
                <li key={l.item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
                  <span className="min-w-0 flex-1 basis-40"><span className="block font-medium truncate">{l.item.name}</span>
                    <span className="block text-xs text-muted-foreground">{withUnit(cur, l.item.unit)} here{kind === "transfer" && to ? ` · ${qtyText(l.item.byLocation[to] ?? 0)} at the other` : ""}</span></span>
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">{kind === "adjust" ? "Counted" : "Qty"}
                    <input ref={(el) => { qtyRefs.current[l.item.id] = el; }} inputMode="decimal" aria-label={`${kind === "adjust" ? "Counted" : "Quantity"} for ${l.item.name}`}
                      className={`${field} !w-24 text-right tabular-nums`} value={l.qty} onChange={(e) => upd(l.item.id, "qty", e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (document.querySelector('[aria-label="Search or scan an item"]') as HTMLInputElement | null)?.focus(); } }} /></label>
                  {kind === "in" && manager && (
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">Cost ₹
                      <input inputMode="decimal" aria-label={`Cost for ${l.item.name}`} className={`${field} !w-24 text-right tabular-nums`} value={l.cost} onChange={(e) => upd(l.item.id, "cost", e.target.value)} /></label>
                  )}
                  {diff !== null && Number.isFinite(diff) && <span className={`text-xs tabular-nums w-16 text-right ${diff > 0 ? "text-green-700" : diff < 0 ? "text-red-600" : "text-muted-foreground"}`}>{diff > 0 ? "+" : diff < 0 ? "−" : ""}{qtyText(Math.abs(diff))}</span>}
                  <button type="button" aria-label={`Remove ${l.item.name}`} className="p-1.5 rounded hover:bg-muted text-muted-foreground" onClick={() => setLines(lines.filter((x) => x.item.id !== l.item.id))}><Trash2 className="w-4 h-4" /></button>
                </li>
              );
            })}
          </ul>
        )}

        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Note (optional)</span>
          <input className={field} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={kind === "in" ? "Supplier, bill number…" : kind === "out" ? "Why: sold, used on a job, damaged…" : kind === "adjust" ? "e.g. Monthly count" : ""} /></label>

        {short.length > 0 && <p className="text-sm text-amber-700 dark:text-amber-400">Not enough stock here: {short.map((l) => `${l.item.name} (${qtyText(here(l.item))} left)`).join(", ")}.</p>}
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <div className="flex items-center gap-3">
          <button className={btnPrimary} disabled={busy || !filled.length || short.length > 0} onClick={save}>{busy ? "Saving…" : `Save ${tab.label.toLowerCase()}${filled.length ? ` · ${filled.length} item${filled.length === 1 ? "" : "s"}` : ""}`}</button>
          {lines.length > 0 && <button type="button" className={btnGhost} onClick={() => setLines([])}>Clear</button>}
        </div>
      </section>
      {items && items.length === 0 && <p className="text-sm text-muted-foreground">No items are tracked yet. <Link className="text-indigo-600 hover:underline" href="/inventory/items">Add items</Link> first.</p>}
    </Page>
  );
}
