"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, CheckCircle2, ClipboardCheck, ListPlus, Plus, Trash2 } from "lucide-react";
import {
  ItemPicker, LocationSelect, Page, PageHead, SerialInput, SerialPicker, api, btnGhost, btnPrimary, card, field, fmtDate, qtyText, rupeesIn, toRupees, today,
  useInvMeta, useItems, useTracking, withUnit, type Item, type TrackInfo,
} from "./shared";
import { SelectField } from "@/components/ui/select-field";

type Kind = "in" | "out" | "transfer" | "adjust";
/** One row on the form. Batch items in a count get one row per batch; everything else one row per item. */
type Line = { key: string; item: Item; qty: string; cost: string; serials: string[]; extra: string[]; batchId: string; batchNo: string; expiry: string };

const TABS: { id: Kind; label: string; icon: typeof ArrowDownToLine; tone: string; hint: string; managerOnly?: boolean }[] = [
  { id: "in", label: "Stock in", icon: ArrowDownToLine, tone: "text-green-600", hint: "Goods arrived: from a supplier, returned by a customer, made in-house." },
  { id: "out", label: "Stock out", icon: ArrowUpFromLine, tone: "text-orange-600", hint: "Goods left: sold over the counter, used, damaged or given away." },
  { id: "transfer", label: "Transfer", icon: ArrowLeftRight, tone: "text-blue-600", hint: "Move stock from one location to another." },
  { id: "adjust", label: "Stock count", icon: ClipboardCheck, tone: "text-violet-600", hint: "Enter what you actually counted. The difference is booked; items you leave blank don't change.", managerOnly: true },
];

function L({ children, label }: { children: React.ReactNode; label: string }) {
  return <label className="flex items-center gap-1.5 text-xs text-muted-foreground">{label}{children}</label>;
}

const blank = (item: Item, key = item.id): Line => ({ key, item, qty: "", cost: toRupees(item.costRate), serials: [], extra: [], batchId: "", batchNo: "", expiry: "" });

export function RecordStock() {
  const sp = useSearchParams();
  const { meta } = useInvMeta();
  const { items, reload } = useItems();
  const { info, load, refreshAll } = useTracking();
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
  const qtyRefs = useRef<Record<string, HTMLElement | null>>({});
  const focusNext = useRef<string | null>(null);

  useEffect(() => {
    if (!meta || loc) return;
    setLoc(meta.locations[0]?.id ?? "");
    setTo(meta.locations[1]?.id ?? "");
  }, [meta, loc]);
  useEffect(() => { if (focusNext.current) { qtyRefs.current[focusNext.current]?.focus(); focusNext.current = null; } });
  useEffect(() => { if (kind === "adjust" && meta && !manager) setKind("in"); }, [kind, meta, manager]);

  const here = (it: Item) => it.byLocation[loc] ?? 0;
  const serialsHere = (t?: TrackInfo) => (t?.serials ?? []).filter((s) => s.locationId === loc).map((s) => s.serial);
  const batchesHere = (t?: TrackInfo) => (t?.batches ?? []).filter((b) => (b.byLocation[loc] ?? 0) > 0);

  async function add(it: Item) {
    setDone(null);
    if (lines.some((l) => l.item.id === it.id)) { qtyRefs.current[lines.find((l) => l.item.id === it.id)!.key]?.focus(); return; }
    let t: TrackInfo | undefined = info[it.id];
    if (it.tracking !== "none" && !t) t = (await load(it.id)) ?? undefined;
    if (kind === "adjust" && it.tracking === "batch") {
      const bs = (t?.batches ?? []).filter((b) => (b.byLocation[loc] ?? 0) > 0);
      const rows = bs.map((b) => ({ ...blank(it, `${it.id}|${b.id}`), batchId: b.id }));
      setLines((ls) => [...ls, ...(rows.length ? rows : [{ ...blank(it, `${it.id}|new`) }])]);
      return;
    }
    // A count of a serial item starts with everything the books say is here, ticked
    const ln = blank(it);
    if (kind === "adjust" && it.tracking === "serial") ln.serials = serialsHere(t);
    setLines((ls) => [...ls, ln]); focusNext.current = ln.key;
  }
  // Opened from an item page: start with that item
  useEffect(() => {
    if (seeded.current || !items || !loc) return;
    seeded.current = true;
    const it = items.find((i) => i.id === sp.get("item"));
    if (it) void add(it);
  }, [items, loc]); // eslint-disable-line react-hooks/exhaustive-deps
  // Another location: serials and batches picked for the old one no longer apply
  useEffect(() => { setLines((ls) => ls.map((l) => (l.item.tracking === "none" ? l : { ...l, serials: kind === "in" ? l.serials : [], batchId: kind === "in" ? l.batchId : "" }))); }, [loc]); // eslint-disable-line react-hooks/exhaustive-deps

  function switchKind(k: Kind) {
    if ((k === "adjust") !== (kind === "adjust") && lines.some((l) => l.item.tracking !== "none")) setLines([]);
    else setLines((ls) => ls.map((l) => ({ ...l, serials: [], extra: [], batchId: "" })));
    setKind(k); setErr(""); setDone(null);
  }
  const addAll = async () => {
    const have = new Set(lines.map((l) => l.item.id));
    for (const it of (items ?? []).filter((i) => !have.has(i.id))) await add(it);
  };
  const upd = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addBatchRow = (it: Item) => setLines((ls) => [...ls, blank(it, `${it.id}|new${Date.now()}`)]);

  const count = (l: Line) => (l.item.tracking === "serial" ? (kind === "adjust" ? l.serials.length + l.extra.length : l.serials.length) : Number(l.qty));
  const isFilled = (l: Line) => (l.item.tracking === "serial" ? (kind === "adjust" ? true : l.serials.length > 0) : l.qty.trim() !== "");
  const filled = lines.filter(isFilled);
  const tab = TABS.find((t) => t.id === kind)!;
  const short = (kind === "out" || kind === "transfer") ? filled.filter((l) => {
    if (l.item.tracking === "serial") return false;
    if (l.item.tracking === "batch" && l.batchId) return Number(l.qty) > (info[l.item.id]?.batches.find((b) => b.id === l.batchId)?.byLocation[loc] ?? 0) + 1e-9;
    return !meta?.settings.allowNegative || l.item.tracking === "batch" ? Number(l.qty) > here(l.item) + 1e-9 : false;
  }) : [];

  async function save() {
    setErr("");
    for (const l of filled) {
      if (l.item.tracking === "serial") continue;
      if (!Number.isFinite(Number(l.qty)) || Number(l.qty) < 0 || (kind !== "adjust" && Number(l.qty) === 0)) { setErr(`Check the quantity for ${l.item.name}`); return; }
      if (l.item.tracking === "batch" && (kind === "in" || (kind === "adjust" && !l.batchId)) && !l.batchNo.trim()) { setErr(`Enter the batch number for ${l.item.name}`); return; }
    }
    if (!filled.length) { setErr(kind === "adjust" ? "Enter the counted quantity for at least one item" : "Add at least one item with a quantity"); return; }
    setBusy(true);
    const r = await api<{ number: number; groupId: string; low: number }>("/api/inventory/moves", { method: "POST", body: JSON.stringify({
      kind, date, locationId: loc, toLocationId: kind === "transfer" ? to : null, note,
      lines: filled.map((l) => ({
        itemId: l.item.id, qty: count(l),
        ...(l.item.tracking === "serial" ? { serials: kind === "adjust" ? [...l.serials, ...l.extra] : l.serials } : {}),
        ...(l.item.tracking === "batch" ? (l.batchId ? { batchId: l.batchId } : { batchNo: l.batchNo, expiry: l.expiry || null }) : {}),
        ...(kind === "in" && manager && l.cost.trim() !== "" ? { costRate: rupeesIn(l.cost) } : {}),
      })),
    }) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't save"); return; }
    setDone(r.data); setLines([]); setNote(""); void reload(); refreshAll();
  }

  if (!meta) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  if (meta.role === "viewer") return <Page><p className="text-sm text-muted-foreground">You have view-only access to Inventory.</p></Page>;
  const tabs = TABS.filter((t) => !t.managerOnly || manager).filter((t) => t.id !== "transfer" || meta.locations.length > 1);

  return (
    <Page>
      <PageHead title="Record stock" sub={tab.hint} />
      <div role="tablist" aria-label="What happened" className="grid grid-cols-2 sm:flex gap-2">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={kind === t.id} onClick={() => switchKind(t.id)}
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
          <div className="flex-1 min-w-[220px]">{items && <ItemPicker items={items} onPick={(it) => void add(it)} exclude={lines.map((l) => l.item.id)} locationId={loc} autoFocus={!sp.get("item")} />}</div>
          {kind === "adjust" && <button type="button" className={btnGhost} onClick={() => void addAll()} disabled={!items?.length}><ListPlus className="w-4 h-4" /> Count every item</button>}
        </div>

        {lines.length > 0 && (
          <ul className="divide-y rounded-xl border">
            {lines.map((l, i) => {
              const it = l.item, t = info[it.id];
              const batch = it.tracking === "batch" && l.batchId ? t?.batches.find((b) => b.id === l.batchId) : null;
              const cur = batch ? batch.byLocation[loc] ?? 0 : here(it);
              const n = count(l);
              const diff = kind === "adjust" && isFilled(l) && Number.isFinite(n) ? n - cur : null;
              const firstOfItem = lines.findIndex((x) => x.item.id === it.id) === i;
              return (
                <li key={l.key} className="px-3 py-2.5 space-y-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="min-w-0 flex-1 basis-40"><span className="block font-medium truncate">{firstOfItem ? it.name : <span className="text-muted-foreground">↳ {it.name}</span>}</span>
                      <span className="block text-xs text-muted-foreground">{batch ? `Batch ${batch.batchNo}${batch.expiry ? ` · exp ${fmtDate(batch.expiry)}` : ""} · ` : ""}{withUnit(cur, it.unit)} here{kind === "transfer" && to ? ` · ${qtyText(it.byLocation[to] ?? 0)} at the other` : ""}</span></span>
                    {it.tracking !== "serial" && (
                      <L label={kind === "adjust" ? "Counted" : "Qty"}>
                        <input ref={(el) => { qtyRefs.current[l.key] = el; }} inputMode="decimal" aria-label={`${kind === "adjust" ? "Counted" : "Quantity"} for ${it.name}${batch ? ` batch ${batch.batchNo}` : ""}`}
                          className={`${field} !w-24 text-right tabular-nums`} value={l.qty} onChange={(e) => upd(l.key, { qty: e.target.value })}
                          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (document.querySelector('[aria-label="Search or scan an item"]') as HTMLInputElement | null)?.focus(); } }} /></L>
                    )}
                    {it.tracking === "serial" && <span className="text-xs text-muted-foreground tabular-nums">{n} piece{n === 1 ? "" : "s"}</span>}
                    {kind === "in" && manager && (
                      <L label="Cost ₹"><input inputMode="decimal" aria-label={`Cost for ${it.name}`} className={`${field} !w-24 text-right tabular-nums`} value={l.cost} onChange={(e) => upd(l.key, { cost: e.target.value })} /></L>
                    )}
                    {diff !== null && <span className={`text-xs tabular-nums w-16 text-right ${diff > 0 ? "text-green-700" : diff < 0 ? "text-red-600" : "text-muted-foreground"}`}>{diff > 0 ? "+" : diff < 0 ? "−" : ""}{qtyText(Math.abs(diff))}</span>}
                    <button type="button" aria-label={`Remove ${it.name}`} className="p-1.5 rounded hover:bg-muted text-muted-foreground" onClick={() => setLines(lines.filter((x) => x.key !== l.key))}><Trash2 className="w-4 h-4" /></button>
                  </div>

                  {/* Serial numbers */}
                  {it.tracking === "serial" && kind === "in" && <SerialInput label={`Serial numbers for ${it.name}`} value={l.serials} onChange={(v) => upd(l.key, { serials: v })} />}
                  {it.tracking === "serial" && (kind === "out" || kind === "transfer") && <SerialPicker label={`Serial numbers of ${it.name} going ${kind === "out" ? "out" : "across"}`} available={serialsHere(t)} value={l.serials} onChange={(v) => upd(l.key, { serials: v })} />}
                  {it.tracking === "serial" && kind === "adjust" && (
                    <div className="space-y-1.5">
                      <p className="text-xs text-muted-foreground">Untick any that aren&apos;t on the shelf. Add any found that the books don&apos;t have.</p>
                      <SerialPicker label={`Serial numbers of ${it.name} found`} available={serialsHere(t)} value={l.serials} onChange={(v) => upd(l.key, { serials: v })} />
                      <SerialInput label={`Other serial numbers of ${it.name} found`} placeholder="Found but not in the books? Scan here" value={l.extra} onChange={(v) => upd(l.key, { extra: v })} />
                    </div>
                  )}

                  {/* Batches */}
                  {it.tracking === "batch" && (kind === "in" || (kind === "adjust" && !l.batchId)) && (
                    <div className="flex flex-wrap gap-2">
                      <L label="Batch"><input aria-label={`Batch number for ${it.name}`} list={`batches-${it.id}`} className={`${field} !w-36`} value={l.batchNo}
                        onChange={(e) => { const b = t?.batches.find((x) => x.batchNo.toLowerCase() === e.target.value.trim().toLowerCase()); upd(l.key, { batchNo: e.target.value, expiry: b?.expiry ?? l.expiry }); }} /></L>
                      <datalist id={`batches-${it.id}`}>{t?.batches.map((b) => <option key={b.id} value={b.batchNo} />)}</datalist>
                      <L label="Expiry"><input type="date" aria-label={`Expiry for ${it.name}`} className={`${field} !w-40`} value={l.expiry} onChange={(e) => upd(l.key, { expiry: e.target.value })} /></L>
                    </div>
                  )}
                  {it.tracking === "batch" && (kind === "out" || kind === "transfer") && (
                    <L label="Batch">
                      <SelectField aria-label={`Batch of ${it.name}`} className={`${field} !w-auto`} value={l.batchId} onChange={(e) => upd(l.key, { batchId: e.target.value })}>
                        <option value="">Earliest expiry first</option>
                        {batchesHere(t).map((b) => <option key={b.id} value={b.id}>{b.batchNo}{b.expiry ? ` · exp ${fmtDate(b.expiry)}` : ""} · {qtyText(b.byLocation[loc] ?? 0)} here</option>)}
                      </SelectField>
                    </L>
                  )}
                  {it.tracking === "batch" && kind === "adjust" && lines.filter((x) => x.item.id === it.id).at(-1)?.key === l.key && (
                    <button type="button" className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline" onClick={() => addBatchRow(it)}><Plus className="w-3 h-3" /> A batch found that isn&apos;t listed</button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Note (optional)</span>
          <input className={field} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={kind === "in" ? "Supplier, bill number…" : kind === "out" ? "Why: sold, used on a job, damaged…" : kind === "adjust" ? "e.g. Monthly count" : ""} /></label>

        {short.length > 0 && <p className="text-sm text-amber-700 dark:text-amber-400">Not enough stock here: {short.map((l) => l.item.name).join(", ")}.</p>}
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <div className="flex items-center gap-3">
          <button className={btnPrimary} disabled={busy || !filled.length || short.length > 0} onClick={save}>{busy ? "Saving…" : `Save ${tab.label.toLowerCase()}${filled.length ? ` · ${new Set(filled.map((l) => l.item.id)).size} item${new Set(filled.map((l) => l.item.id)).size === 1 ? "" : "s"}` : ""}`}</button>
          {lines.length > 0 && <button type="button" className={btnGhost} onClick={() => setLines([])}>Clear</button>}
        </div>
      </section>
      {items && items.length === 0 && <p className="text-sm text-muted-foreground">No items are tracked yet. <Link className="text-indigo-600 hover:underline" href="/inventory/items">Add items</Link> first.</p>}
    </Page>
  );
}
