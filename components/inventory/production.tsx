"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Factory, Hammer, Plus, Trash2, X } from "lucide-react";
import { EmptyState } from "@/components/ui/stat-card";
import {
  ItemPicker, KindChip, LocationSelect, Page, PageHead, Toast, TrackText, api, btnGhost, btnPrimary, card, field, fmtDate, inr, qtyText, rupeesIn, toRupees, today,
  useConfirm, useInvMeta, useItems, withUnit, type Item, type Move, type Msg,
} from "./shared";
import { SelectField } from "@/components/ui/select-field";

type BomLine = { id: string; itemId: string; name: string; unit: string | null; qty: number };
type Bom = { id: string; itemId: string; itemName: string; unit: string | null; name: string; outputQty: number; extraCost: number; notes: string | null; lines: BomLine[]; unitCost: number };
type WO = { id: string; ref: string; bomId: string; itemId: string; itemName: string; unit: string | null; qty: number; produced: number; locationId: string; locationName: string;
  status: "planned" | "in_progress" | "done" | "cancelled"; dueDate: string | null; notes: string | null; cost: number; overdue: boolean; createdAt: string };
type Need = { itemId: string; name: string; unit: string | null; need: number; have: number; short: number; costRate: number };

const WO_STATUS: Record<WO["status"], { label: string; cls: string }> = {
  planned: { label: "Planned", cls: "bg-muted text-muted-foreground" },
  in_progress: { label: "In progress", cls: "bg-blue-500/10 text-blue-700 dark:text-blue-400" },
  done: { label: "Done", cls: "bg-green-500/10 text-green-700 dark:text-green-400" },
  cancelled: { label: "Cancelled", cls: "bg-muted text-muted-foreground line-through" },
};
function WOChip({ w }: { w: Pick<WO, "status" | "overdue"> }) {
  const s = WO_STATUS[w.status];
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${w.overdue ? "bg-red-500/10 text-red-700 dark:text-red-400" : s.cls}`}>{w.overdue ? "Late" : s.label}</span>;
}

export function ProductionPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const { meta } = useInvMeta();
  const [tab, setTab] = useState<"orders" | "boms">(sp.get("tab") === "boms" ? "boms" : "orders");
  const [boms, setBoms] = useState<Bom[] | null>(null);
  const [orders, setOrders] = useState<WO[] | null>(null);
  const [panel, setPanel] = useState<"" | "wo" | "bom">("");
  const [editBom, setEditBom] = useState<Bom | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const loadB = () => api<{ boms: Bom[] }>("/api/inventory/boms").then((r) => setBoms(r.ok ? r.data.boms : []));
  const loadW = () => api<{ orders: WO[] }>("/api/inventory/production").then((r) => setOrders(r.ok ? r.data.orders : []));
  useEffect(() => { void loadB(); void loadW(); }, []);
  const manager = meta?.role === "manager";
  if (meta && !meta.making) return <Page><p className="text-sm text-muted-foreground">Manufacturing needs DBS Easy Inventory.</p></Page>;
  return (
    <Page wide>
      <PageHead title="Production" sub="What goes into what you make, and work orders to make it">
        {manager && tab === "orders" && <button className={btnPrimary} onClick={() => setPanel(panel === "wo" ? "" : "wo")} disabled={!boms?.length}>{panel === "wo" ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />} Work order</button>}
        {manager && tab === "boms" && <button className={btnPrimary} onClick={() => { setEditBom(null); setPanel(panel === "bom" ? "" : "bom"); }}>{panel === "bom" ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />} Bill of materials</button>}
      </PageHead>
      <div role="tablist" className="flex gap-1.5">
        {([["orders", "Work orders"], ["boms", "Bills of materials"]] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setPanel(""); router.replace(`/inventory/production${id === "boms" ? "?tab=boms" : ""}`); }}
            className={`h-8 px-3 rounded-full border text-sm ${tab === id ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-muted"}`}>{label}</button>
        ))}
      </div>
      {panel === "wo" && boms && <NewWO boms={boms} onDone={(w) => router.push(`/inventory/production/${w.id}`)} onCancel={() => setPanel("")} />}
      {panel === "bom" && <BomForm initial={editBom} onDone={(t) => { setPanel(""); setEditBom(null); setMsg({ ok: true, text: t }); void loadB(); }} onCancel={() => { setPanel(""); setEditBom(null); }} />}

      {tab === "orders" ? (orders === null ? <div className="skeleton h-48 rounded-2xl" /> : orders.length === 0 ? (
        <div className={card}><EmptyState icon={Factory} title="No work orders yet" text={boms?.length ? "Make a work order for what you're producing. Finishing it uses up the components and adds the finished goods." : "First set up a bill of materials: the finished item and what goes into it."} /></div>
      ) : (
        <ul className={`${card} divide-y`}>
          {orders.map((w) => (
            <li key={w.id}><Link href={`/inventory/production/${w.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/30">
              <span className="min-w-0 mr-auto"><span className="flex items-center gap-2"><span className="font-semibold tabular-nums">{w.ref}</span><WOChip w={w} /></span>
                <span className="block text-sm truncate">{w.itemName} × {qtyText(w.qty)}</span>
                <span className="block text-xs text-muted-foreground">{w.locationName}{w.dueDate ? ` · due ${fmtDate(w.dueDate)}` : ""}{w.produced ? ` · ${qtyText(w.produced)} made` : ""}</span></span>
              {meta?.seesCost && w.cost > 0 && <span className="tabular-nums text-sm">{inr(w.cost)}</span>}
            </Link></li>
          ))}
        </ul>
      )) : boms === null ? <div className="skeleton h-48 rounded-2xl" /> : boms.length === 0 ? (
        <div className={card}><EmptyState icon={Hammer} title="No bills of materials" text="A bill of materials lists what goes into one batch of a finished item, for example 1 chair = 4 legs + 1 seat + 8 screws." /></div>
      ) : (
        <ul className={`${card} divide-y`}>
          {boms.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="min-w-0 mr-auto"><span className="block font-medium">{b.name}</span>
                <span className="block text-xs text-muted-foreground">Makes {withUnit(b.outputQty, b.unit)} of {b.itemName} · {b.lines.map((l) => `${l.name} ×${qtyText(l.qty)}`).join(", ")}</span></span>
              {meta?.seesCost && <span className="text-sm tabular-nums text-muted-foreground">{inr(b.unitCost, true)} each</span>}
              {manager && <button className="text-sm text-indigo-600 hover:underline" onClick={() => { setEditBom(b); setPanel("bom"); }}>Edit</button>}
            </li>
          ))}
        </ul>
      )}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function BomForm({ initial, onDone, onCancel }: { initial: Bom | null; onDone: (t: string) => void; onCancel: () => void }) {
  const { meta } = useInvMeta();
  const { items } = useItems();
  const [itemId, setItemId] = useState(initial?.itemId ?? "");
  const [name, setName] = useState(initial?.name ?? "");
  const [out, setOut] = useState(String(initial?.outputQty ?? 1));
  const [extra, setExtra] = useState(toRupees(initial?.extraCost ?? 0));
  const [lines, setLines] = useState<{ item: Item | { id: string; name: string; unit: string | null }; qty: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const { confirm, dialog } = useConfirm();
  useEffect(() => { if (initial && items && !lines.length) setLines(initial.lines.map((l) => ({ item: items.find((i) => i.id === l.itemId) ?? { id: l.itemId, name: l.name, unit: l.unit }, qty: String(l.qty) }))); }, [initial, items]); // eslint-disable-line react-hooks/exhaustive-deps
  const pool = (items ?? []).filter((i) => i.tracking !== "serial");
  async function save() {
    setBusy(true); setErr("");
    const r = await api(initial ? `/api/inventory/boms/${initial.id}` : "/api/inventory/boms", { method: initial ? "PATCH" : "POST", body: JSON.stringify({ itemId, name, outputQty: Number(out), extraCost: rupeesIn(extra || "0"), lines: lines.map((l) => ({ itemId: l.item.id, qty: Number(l.qty) })) }) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't save"); return; }
    onDone(initial ? "Saved" : "Bill of materials added");
  }
  async function remove() {
    if (!initial || !(await confirm({ title: `Remove ${initial.name}?`, body: "Work orders already made from it keep working.", action: "Remove", danger: true }))) return;
    await api(`/api/inventory/boms/${initial.id}`, { method: "DELETE" });
    onDone("Removed");
  }
  return (
    <section className={`${card} p-4 md:p-5 space-y-4`}>
      <h2 className="font-semibold">{initial ? "Edit bill of materials" : "New bill of materials"}</h2>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <label className="block text-sm sm:col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Finished item</span>
          <SelectField className={field} value={itemId} onChange={(e) => { setItemId(e.target.value); if (!name) setName(pool.find((i) => i.id === e.target.value)?.name ?? ""); }}>
            <option value="">Choose…</option>{pool.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</SelectField></label>
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">One batch makes</span><input className={field} inputMode="decimal" value={out} onChange={(e) => setOut(e.target.value)} /></label>
        {meta?.seesCost && <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Extra cost per batch ₹ (labour…)</span><input className={field} inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} /></label>}
        <label className="block text-sm sm:col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Name</span><input className={field} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Chair, standard" /></label>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">Components for one batch</p>
        <ItemPicker items={pool.filter((i) => i.id !== itemId)} onPick={(it) => setLines([...lines, { item: it, qty: "" }])} exclude={lines.map((l) => l.item.id)} placeholder="Add a component" />
        {lines.length > 0 && (
          <ul className="divide-y rounded-xl border">
            {lines.map((l) => (
              <li key={l.item.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="mr-auto truncate">{l.item.name}</span>
                <input inputMode="decimal" aria-label={`Quantity of ${l.item.name}`} className={`${field} !w-24 text-right`} value={l.qty} onChange={(e) => setLines(lines.map((x) => (x.item.id === l.item.id ? { ...x, qty: e.target.value } : x)))} autoFocus={!l.qty} />
                <span className="text-xs text-muted-foreground w-10">{l.item.unit ?? ""}</span>
                <button aria-label={`Remove ${l.item.name}`} className="p-1.5 rounded hover:bg-muted text-muted-foreground" onClick={() => setLines(lines.filter((x) => x.item.id !== l.item.id))}><Trash2 className="w-4 h-4" /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <div className="flex gap-2"><button className={btnPrimary} disabled={busy || !itemId || !lines.length} onClick={save}>{busy ? "Saving…" : "Save"}</button><button className={btnGhost} onClick={onCancel}>Cancel</button>
        {initial && <button className={`${btnGhost} text-red-600 ml-auto`} onClick={remove}>Remove</button>}</div>
      {dialog}
    </section>
  );
}

function NewWO({ boms, onDone, onCancel }: { boms: Bom[]; onDone: (w: WO) => void; onCancel: () => void }) {
  const { meta } = useInvMeta();
  const [bomId, setBomId] = useState(boms[0]?.id ?? "");
  const [qty, setQty] = useState("");
  const [loc, setLoc] = useState(meta?.locations[0]?.id ?? "");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function save() {
    setBusy(true); setErr("");
    const r = await api<WO>("/api/inventory/production", { method: "POST", body: JSON.stringify({ bomId, qty: Number(qty), locationId: loc, dueDate: due || null }) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't save"); return; }
    onDone(r.data);
  }
  if (!meta) return null;
  return (
    <section className={`${card} p-4 md:p-5 space-y-4`}>
      <h2 className="font-semibold">New work order</h2>
      <div className="grid sm:grid-cols-4 gap-3">
        <label className="block text-sm sm:col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Make</span>
          <SelectField className={field} value={bomId} onChange={(e) => setBomId(e.target.value)}>{boms.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</SelectField></label>
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">How many</span><input className={field} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus /></label>
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Due (optional)</span><input type="date" className={field} value={due} min={today()} onChange={(e) => setDue(e.target.value)} /></label>
        <LocationSelect label="Made at" value={loc} onChange={setLoc} locations={meta.locations} />
      </div>
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <div className="flex gap-2"><button className={btnPrimary} disabled={busy || !(Number(qty) > 0)} onClick={save}>{busy ? "Saving…" : "Make work order"}</button><button className={btnGhost} onClick={onCancel}>Cancel</button></div>
    </section>
  );
}

export function WOPage({ id }: { id: string }) {
  const { meta } = useInvMeta();
  const [d, setD] = useState<{ wo: WO; bom: Bom | null; needs: Need[]; moves: Move[] } | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [qty, setQty] = useState("");
  const [date, setDate] = useState(today());
  const [batchNo, setBatchNo] = useState("");
  const [expiry, setExpiry] = useState("");
  const [busy, setBusy] = useState(false);
  const { items } = useItems();
  const { confirm, dialog } = useConfirm();
  const load = () => api<{ wo: WO; bom: Bom | null; needs: Need[]; moves: Move[] }>(`/api/inventory/production/${id}`).then((r) => { if (r.ok) { setD(r.data); setQty(String(Math.max(0, r.data.wo.qty - r.data.wo.produced) || "")); } else setErr(r.data.error ?? "Couldn't load"); });
  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <Page><p role="alert" className="text-sm text-red-500">{err}</p></Page>;
  if (!d || !meta) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  const w = d.wo, open = w.status === "planned" || w.status === "in_progress";
  const fin = items?.find((i) => i.id === w.itemId);
  const left = Math.max(0, w.qty - w.produced);
  const scale = left > 0 ? (Number(qty) || 0) / left : 0;
  const short = d.needs.filter((n) => n.need * scale > n.have + 1e-9);
  async function produce() {
    setBusy(true);
    const r = await api<{ status: string }>(`/api/inventory/production/${id}/produce`, { method: "POST", body: JSON.stringify({ qty: Number(qty), date, batchNo: batchNo || (fin?.tracking === "batch" ? w.ref : null), expiry: expiry || null }) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't save" }); return; }
    setMsg({ ok: true, text: r.data.status === "done" ? "Work order done: stock updated" : "Saved: stock updated" }); void load();
  }
  async function status(to: "in_progress" | "cancelled" | "done") {
    if (to !== "in_progress" && !(await confirm({ title: to === "cancelled" ? `Cancel ${w.ref}?` : `Close ${w.ref}?`, body: to === "cancelled" ? "Nothing has been made on it." : "Use this when no more will be made on it.", action: to === "cancelled" ? "Cancel it" : "Close it", danger: to === "cancelled" }))) return;
    const r = await api(`/api/inventory/production/${id}`, { method: "PATCH", body: JSON.stringify({ status: to }) });
    setMsg(r.ok ? { ok: true, text: "Updated" } : { ok: false, text: r.data.error ?? "Couldn't change it" }); void load();
  }
  return (
    <Page>
      <Link href="/inventory/production" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Production</Link>
      <div className="flex flex-wrap items-start gap-3">
        <div className="mr-auto"><h1 className="text-2xl font-bold max-md:font-heading max-md:text-[24px] max-md:font-extrabold max-md:tracking-tight flex items-center gap-2">{w.ref} <WOChip w={w} /></h1>
          <p className="text-sm text-muted-foreground">{w.itemName} × {qtyText(w.qty)} · {w.locationName}{w.dueDate ? ` · due ${fmtDate(w.dueDate)}` : ""} · {qtyText(w.produced)} made so far</p></div>
        {meta.seesCost && w.cost > 0 && <p className="text-right"><span className="block text-xl font-bold tabular-nums">{inr(w.cost, true)}</span><span className="text-xs text-muted-foreground">cost so far</span></p>}
      </div>
      {meta.role === "manager" && open && <div className="flex flex-wrap gap-2">
        {w.status === "planned" && <button className={btnGhost} onClick={() => status("in_progress")}>Start</button>}
        {w.produced === 0 && <button className={`${btnGhost} text-red-600`} onClick={() => status("cancelled")}>Cancel</button>}
        {w.produced > 0 && <button className={btnGhost} onClick={() => status("done")}>Close: no more to make</button>}
      </div>}

      <section className={card}>
        <h2 className="font-semibold px-4 pt-4">{open ? `Components for ${qtyText(left)} still to make` : `Components for ${qtyText(w.qty)}`}</h2>
        <ul className="divide-y mt-2 text-sm">
          {d.needs.map((n) => (
            <li key={n.itemId} className="flex items-center gap-3 px-4 py-2">
              <Link href={`/inventory/items/${n.itemId}`} className="mr-auto truncate hover:underline">{n.name}</Link>
              <span className="tabular-nums">{withUnit(n.need, n.unit)}</span>
              {open && <span className={`tabular-nums text-xs w-28 text-right ${n.short > 0 ? "text-red-600 font-medium" : "text-muted-foreground"}`}>{n.short > 0 ? `${qtyText(n.short)} short` : `${qtyText(n.have)} at ${w.locationName}`}</span>}
            </li>
          ))}
        </ul>
      </section>

      {open && meta.role !== "viewer" && (
        <section className={`${card} p-4 md:p-5 space-y-3`}>
          <h2 className="font-semibold">Record what was made</h2>
          <div className="flex flex-wrap gap-3">
            <label className="text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Made</span><input inputMode="decimal" aria-label="Quantity made" className={`${field} !w-28`} value={qty} onChange={(e) => setQty(e.target.value)} /></label>
            <label className="text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Date</span><input type="date" className={`${field} !w-40`} value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></label>
            {fin?.tracking === "batch" && <>
              <label className="text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Batch</span><input aria-label="Batch number made" className={`${field} !w-36`} value={batchNo} onChange={(e) => setBatchNo(e.target.value)} placeholder={w.ref} /></label>
              <label className="text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Expiry</span><input type="date" className={`${field} !w-40`} value={expiry} onChange={(e) => setExpiry(e.target.value)} /></label>
            </>}
          </div>
          {short.length > 0 && <p className="text-sm text-amber-700 dark:text-amber-400">Not enough {short.map((n) => n.name).join(", ")} at {w.locationName}.{meta.settings.allowNegative ? "" : " Get it in stock first."}</p>}
          <button className={btnPrimary} disabled={busy || !(Number(qty) > 0) || (short.length > 0 && !meta.settings.allowNegative)} onClick={produce}><Factory className="w-4 h-4" /> {busy ? "Saving…" : "Use components and add to stock"}</button>
        </section>
      )}

      {d.moves.length > 0 && (
        <section className={card}>
          <h2 className="font-semibold px-4 pt-4">Stock movements</h2>
          <ul className="divide-y mt-2 text-sm">
            {d.moves.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-4 py-2">
                <KindChip kind={m.qty > 0 ? "in" : "out"} />
                <span className="mr-auto min-w-0"><span className="block truncate">{m.itemName}</span><TrackText m={m} /></span>
                <span className={`tabular-nums ${m.qty > 0 ? "text-green-700 dark:text-green-400" : "text-orange-700 dark:text-orange-400"}`}>{m.qty > 0 ? "+" : "−"}{qtyText(Math.abs(m.qty))}</span>
                <span className="text-xs text-muted-foreground w-24 text-right">{fmtDate(m.date)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {dialog}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}
