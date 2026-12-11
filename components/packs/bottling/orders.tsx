"use client";

import { EditHistory, useEditCounts } from "./history";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, ClipboardList, Link2, Plus, ShoppingCart, Truck, X } from "lucide-react";
import { EmptyState } from "@/components/ui/stat-card";
import { PortalLinks } from "./portal-admin";
import { Chip, NoAccess, NumField, Page, PageHead, PlantSelect, RUN_STATUS, Toast, api, btnGhost, btnPrimary, card, field, fmtDate, inr, qtyText, rupeesIn, today, useConfirm, usePlant, usePlantMeta, rulesFor, type Meta, termsOf, plural } from "./shared";
import { SelectField } from "./select";
import { PickFields, emptyPick, pickBody, pickDone, pickOf, productOf, type Pick } from "./simple-pick";

type Track = { orderedBoxes: number; packed: number; dispatched: number; pendingBottles: number; late: boolean };
type Order = { id: string; ref: string; date: string; locationId: string; party: string; productId: string; bottles: number; rate: number; deliverTo: string | null; materialBy: string | null; requiredDate: string | null; status: string; notes: string | null; track: Track; ready: boolean | null };
type Msg = { ok: boolean; text: string } | null;

export function OrdersPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const { meta, refresh } = usePlantMeta();
  const [rows, setRows] = useState<Order[] | null>(null);
  const [status, setStatus] = useState("open");
  const [adding, setAdding] = useState(!!sp.get("new"));
  const [links, setLinks] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  useEffect(() => { setRows(null); void api<{ orders: Order[] }>(`/api/bottling/orders${status ? `?status=${status}` : ""}`).then((r) => setRows(r.ok ? r.data.orders : [])); }, [status]);
  if (!meta) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  if (!meta.sees.orders) return <NoAccess />;
  const T = termsOf(meta);
  return (
    <Page wide>
      <PageHead title="Sales orders" sub="What clients ordered, whether the material is there, and how far it's got">
        {meta.can.order && <button className={btnGhost} onClick={() => setLinks((x) => !x)}><Link2 className="w-4 h-4" /> Client links</button>}
        {meta.can.order && <button data-phone-action={adding ? undefined : "New order"} className={btnPrimary} onClick={() => setAdding((a) => !a)}>{adding ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />} {adding ? "Close" : "New order"}</button>}
      </PageHead>
      {links && <PortalLinks onMsg={setMsg} />}
      {adding && <OrderForm meta={meta} onDone={(id, t) => { void refresh(); setMsg({ ok: true, text: t }); router.push(`/inventory/plant/orders/${id}`); }} onCancel={() => setAdding(false)} />}
      <div role="tablist" className="flex flex-wrap gap-1.5">
        {[["open", "Open"], ["draft", "Draft"], ["dispatched", "Dispatched"], ["closed", "Closed"], ["", "All"]].map(([id, label]) => (
          <button key={id} role="tab" aria-selected={status === id} onClick={() => setStatus(id)} className={`h-8 px-3 rounded-full border text-sm ${status === id ? "bg-indigo-600 text-white border-indigo-600" : "bg-card hover:bg-muted"}`}>{label}</button>
        ))}
      </div>
      {rows === null ? <div className="skeleton h-64 rounded-2xl" /> : rows.length === 0 ? (
        <div className={card}><EmptyState icon={ClipboardList} title="No orders here" text={`When a client confirms an order, enter it here. The material check tells you at once if ${plural(T.sleeve).toLowerCase()}, ${plural(T.cap).toLowerCase()} or ${plural(T.box).toLowerCase()} are short.`} /></div>
      ) : (
        <ul className={`${card} divide-y`}>
          {rows.map((o) => {
            const p = meta.products.find((x) => x.id === o.productId);
            return (
              <li key={o.id}><Link href={`/inventory/plant/orders/${o.id}`} className="block px-4 py-3 hover:bg-muted/30">
                <span className="flex flex-wrap items-center gap-2"><span className="font-semibold">{o.ref}</span><Chip s={o.status} />{o.ready === false && o.status !== "confirmed" && <span className="text-[11px] text-amber-700">material short</span>}
                  <span className="ml-auto text-xs text-muted-foreground">{o.requiredDate ? <span className={o.track.late ? "text-red-600 font-medium" : ""}>due {fmtDate(o.requiredDate)}</span> : fmtDate(o.date)}</span></span>
                <span className="block text-sm">{o.party} · {p?.name}</span>
                <span className="block text-xs text-muted-foreground">{o.bottles.toLocaleString("en-IN")} {T.units} = {o.track.orderedBoxes} {T.packs} · {o.track.packed} packed · {o.track.dispatched} dispatched{meta.prices && o.rate ? ` · ${inr(o.rate * o.bottles)}` : ""}</span>
              </Link></li>
            );
          })}
        </ul>
      )}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function OrderForm({ meta, initial, onDone, onCancel }: { meta: Meta; initial?: Order; onDone: (id: string, t: string) => void; onCancel: () => void }) {
  const T = termsOf(meta);
  const [plant, setPlant] = usePlant(meta);
  const [f, setF] = useState({ date: initial?.date ?? today(), party: initial?.party ?? "", productId: initial?.productId ?? "", bottles: initial ? String(initial.bottles) : "", rate: initial?.rate ? String(initial.rate / 100) : "",
    deliverTo: initial?.deliverTo ?? "", materialBy: initial?.materialBy ?? "", requiredDate: initial?.requiredDate ?? "", notes: initial?.notes ?? "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const simple = meta.settings.simple;
  const [pick, setPick] = useState<Pick>(() => (initial ? pickOf(meta, initial.productId) : emptyPick));
  const p = simple ? productOf(meta, pick, plant) : meta.products.find((x) => x.id === f.productId);
  const per = p?.perBox ?? (simple ? rulesFor(meta, plant).perBox : 0);
  const b = Number(f.bottles || 0);
  const parties = [...new Set(meta.brands.map((x) => x.party).filter(Boolean))] as string[];
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  async function save(confirm: boolean) {
    if (simple && !pickDone(pick)) { setErr(`Choose the brand, size and ${T.capType.toLowerCase()}`); return; }
    setBusy(true); setErr("");
    const body = { ...f, ...(simple ? (p ? { productId: p.id } : pickBody(pick)) : {}), locationId: plant, bottles: b, rate: f.rate ? rupeesIn(f.rate) : 0, confirm };
    const r = await api<{ order: { id: string; ref: string; status: string }; purchase: { made: string[]; noSupplier: string[] } | null; warning: string | null }>(initial ? `/api/bottling/orders/${initial.id}` : "/api/bottling/orders",
      { method: initial ? "PATCH" : "POST", body: JSON.stringify(initial ? { action: "edit", ...body } : body) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't save"); return; }
    const pu = r.data.purchase;
    onDone(r.data.order.id, [`${r.data.order.ref} saved`, r.data.order.status === "ready" ? "material ready" : r.data.order.status === "confirmed" ? "material short" : "", pu?.made.length ? `draft ${pu.made.join(", ")} for the shortfall` : "", r.data.warning].filter(Boolean).join(" · "));
  }
  return (
    <section data-phone-nofab className={`${card} p-4 md:p-5 space-y-4`}>
      <h2 className="font-semibold">{initial ? `Edit ${initial.ref}` : "New sales order"}</h2>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {!initial && meta.plants.length > 1 && <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Plant</span><PlantSelect meta={meta} value={plant} onChange={setPlant} /></label>}
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Order date</span><input type="date" className={`${field} h-11`} value={f.date} onChange={(e) => set("date")(e.target.value)} /></label>
        <label className="block text-sm col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Party</span><input className={`${field} h-11`} list="btl-parties" value={f.party} onChange={(e) => set("party")(e.target.value)} />
          <datalist id="btl-parties">{parties.map((x) => <option key={x} value={x} />)}</datalist></label>
        {simple ? <PickFields meta={meta} plant={plant} value={pick} onChange={(x) => { setPick(x); const party = meta.brands.find((y) => y.id === x.brandId)?.party; if (!f.party.trim() && party) set("party")(party); }} /> : <label className="block text-sm col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Product</span>
          <SelectField className={`${field} h-11`} value={f.productId} onChange={(e) => set("productId")(e.target.value)}><option value="">Choose brand, size and pack…</option>{meta.products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</SelectField></label>}
        <NumField label={`Quantity (${T.units})`} value={f.bottles} onChange={set("bottles")} hint={per && b ? `${Math.floor(b / per)} ${T.packs}${b % per ? ` + ${b % per} loose: not a whole number of ${T.packs}` : ""}` : undefined} />
        {meta.prices && <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">{simple ? "MRP" : "Rate"} per {T.unit} ₹</span><input inputMode="decimal" className={`${field} h-11`} value={f.rate} onChange={(e) => set("rate")(e.target.value)} /></label>}
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Material needed by</span><input type="date" className={`${field} h-11`} value={f.materialBy} onChange={(e) => set("materialBy")(e.target.value)} /></label>
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Dispatch by</span><input type="date" className={`${field} h-11`} value={f.requiredDate} onChange={(e) => set("requiredDate")(e.target.value)} /></label>
        <label className="block text-sm col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Deliver to</span><input className={`${field} h-11`} value={f.deliverTo} onChange={(e) => set("deliverTo")(e.target.value)} /></label>
      </div>
      <input className={field} placeholder="Notes (optional)" value={f.notes} onChange={(e) => set("notes")(e.target.value)} />
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <div className="flex flex-wrap gap-2">
        {initial ? <button className={btnPrimary} disabled={busy} onClick={() => save(false)}>Save</button> : <>
          <button className={btnPrimary} disabled={busy} onClick={() => save(true)}>Save and confirm</button>
          <button className={btnGhost} disabled={busy} onClick={() => save(false)}>Save as draft</button></>}
        <button className={btnGhost} onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}

type Detail = { order: Order; track: Track & { perBox?: number }; check: { lines: { itemId: string; name: string; kind: string; need: number; stock: number; free: number; short: number; client: string | null }[]; short: unknown[] };
  runs: { id: string; number: number; date: string; filled: number; boxes: number; status: string; batchNo: string }[]; dispatches: { id: string; challan: string; date: string; boxes: number; damaged: number; status: string; invoiceNo: string | null }[] };

export function OrderPage({ id }: { id: string }) {
  const { meta } = usePlantMeta();
  const [d, setD] = useState<Detail | null>(null);
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const { confirm, dialog } = useConfirm();
  const load = () => api<Detail>(`/api/bottling/orders/${id}`).then((r) => r.ok && setD(r.data));
  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useEditCounts(meta, "order", d);
  const edits = counts[id] ?? 0;
  if (!meta || !d) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  const T = termsOf(meta);
  const o = d.order, p = meta.products.find((x) => x.id === o.productId);
  async function act(action: string, ask?: string) {
    if (ask && !(await confirm({ title: ask, action: "Yes", danger: action === "cancel" }))) return;
    const r = await api<{ made?: string[]; noSupplier?: string[]; clientSends?: string[]; purchase?: { made: string[] } }>(`/api/bottling/orders/${id}`, { method: "PATCH", body: JSON.stringify({ action }) });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't do that" }); return; }
    const made = r.data.made ?? r.data.purchase?.made ?? [];
    setMsg({ ok: true, text: action === "raise_po" ? ([made.length ? `Draft ${made.join(", ")} made` : "", r.data.noSupplier?.length ? `Set a usual supplier for: ${r.data.noSupplier.join(", ")}` : "", r.data.clientSends?.length ? `Ask ${o.party} to send: ${r.data.clientSends.join(", ")}` : ""].filter(Boolean).join(" · ") || "Nothing more to order") : "Done" });
    void load();
  }
  const open = !["closed", "cancelled", "dispatched"].includes(o.status);
  return (
    <Page>
      <Link href="/inventory/plant/orders" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Sales orders</Link>
      <div className="flex flex-wrap items-start gap-3">
        <div className="mr-auto"><h1 className="text-2xl font-bold max-md:font-heading max-md:text-[24px] max-md:font-extrabold max-md:tracking-tight flex items-center gap-2">{o.ref} <Chip s={o.status} /></h1>
          <p className="text-sm text-muted-foreground">{o.party} · {p?.name} · {fmtDate(o.date)}{o.deliverTo ? ` · to ${o.deliverTo}` : ""}</p></div>
        {meta.prices && o.rate > 0 && <p className="text-right"><span className="block text-xl font-bold">{inr(o.rate * o.bottles)}</span><span className="text-xs text-muted-foreground">{inr(o.rate, true)} a {T.unit}</span></p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {meta.can.order && o.status === "draft" && <button className={btnPrimary} onClick={() => act("confirm")}>Confirm order</button>}
        {(meta.can.purchase || meta.can.order) && open && d.check.short.length > 0 && o.status !== "draft" && <button className={btnGhost} onClick={() => act("raise_po")}><ShoppingCart className="w-4 h-4" /> Order the shortfall</button>}
        {meta.can.dispatch && ["packed", "production", "part_dispatched"].includes(o.status) && <Link className={btnGhost} href={`/inventory/plant/dispatch?new=1&order=${o.id}`}><Truck className="w-4 h-4" /> Dispatch</Link>}
        {meta.can.order && !["closed", "cancelled"].includes(o.status) && <button className={btnGhost} onClick={() => setEditing((e) => !e)}>Edit</button>}
        {meta.can.order && ["dispatched", "part_dispatched", "packed"].includes(o.status) && <button className={btnGhost} onClick={() => act("close", "Close this order? (delivered and done)")}>Close</button>}
        {meta.can.order && ["draft", "confirmed", "ready"].includes(o.status) && <button className={`${btnGhost} text-red-600`} onClick={() => act("cancel", `Cancel ${o.ref}?`)}>Cancel order</button>}
      </div>
      {editing && <OrderForm meta={meta} initial={o} onDone={() => { setEditing(false); setMsg({ ok: true, text: "Saved" }); void load(); }} onCancel={() => setEditing(false)} />}
      <EditHistory meta={meta} type="order" id={o.id} count={edits} />
      <section className={`${card} p-4`}>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
          <div><p className="text-xs text-muted-foreground">Ordered</p><p className="font-semibold tabular-nums">{d.track.orderedBoxes} {T.packs}</p><p className="text-xs text-muted-foreground">{o.bottles.toLocaleString("en-IN")} {T.units}</p></div>
          <div><p className="text-xs text-muted-foreground">Packed</p><p className="font-semibold tabular-nums">{d.track.packed}</p></div>
          <div><p className="text-xs text-muted-foreground">Dispatched</p><p className="font-semibold tabular-nums">{d.track.dispatched}</p></div>
          <div><p className="text-xs text-muted-foreground">Dispatch by</p><p className={`font-semibold ${d.track.late ? "text-red-600" : ""}`}>{o.requiredDate ? fmtDate(o.requiredDate) : "–"}</p></div>
        </div>
      </section>
      {open && d.check.lines.length > 0 && (
        <section className={card}>
          <h2 className="font-semibold px-4 pt-4">Material check <span className="text-xs font-normal text-muted-foreground">(still to make, with {p?.wastePct ?? meta.settings.wasteAllowPct}% wastage allowance)</span></h2>
          <div className="overflow-x-auto mt-2"><table className="w-full text-sm min-w-[480px]">
            <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className="px-4 py-2 font-medium">Material</th><th className="px-2 py-2 font-medium text-right">Needed</th><th className="px-2 py-2 font-medium text-right">In stock</th><th className="px-2 py-2 font-medium text-right">Free</th><th className="px-4 py-2 font-medium text-right">Short</th></tr></thead>
            <tbody className="divide-y">{d.check.lines.map((l) => (
              <tr key={l.itemId}><td className="px-4 py-2"><Link className="hover:underline" href={`/inventory/items/${l.itemId}`}>{l.name}</Link></td><td className="px-2 py-2 text-right tabular-nums">{qtyText(l.need)}</td><td className="px-2 py-2 text-right tabular-nums">{qtyText(l.stock)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{qtyText(l.free)}</td><td className={`px-4 py-2 text-right tabular-nums font-medium ${l.short ? (l.client ? "text-amber-700" : "text-red-600") : "text-green-700"}`}>{l.short ? <>{qtyText(l.short)}{l.client && <span className="block text-[10px] font-normal">client sends</span>}</> : "OK"}</td></tr>
            ))}</tbody></table></div>
        </section>
      )}
      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <section className={card}><h2 className="font-semibold px-4 pt-4">Production</h2>
          {d.runs.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">Nothing made yet.</p> : <ul className="divide-y mt-2 text-sm">{d.runs.map((r) => <li key={r.id}><Link href={`/inventory/plant/production?run=${r.id}`} className="flex items-center gap-2 px-4 py-2 hover:bg-muted/40"><span className="font-medium">#{r.number}</span><Chip s={r.status} map={RUN_STATUS} /><span className="text-muted-foreground mr-auto">{fmtDate(r.date)}</span><span className="tabular-nums">{r.boxes} {T.packs}</span></Link></li>)}</ul>}
        </section>
        <section className={card}><h2 className="font-semibold px-4 pt-4">Dispatches</h2>
          {d.dispatches.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">Nothing dispatched yet.</p> : <ul className="divide-y mt-2 text-sm">{d.dispatches.map((x) => <li key={x.id} className={`flex items-center gap-2 px-4 py-2 ${x.status === "reversed" ? "opacity-60 line-through" : ""}`}><span className="font-medium">{x.challan}</span><span className="text-muted-foreground mr-auto">{fmtDate(x.date)}{x.invoiceNo ? ` · ${x.invoiceNo}` : ""}</span><span className="tabular-nums">{x.boxes} {T.packs}{x.damaged ? ` +${x.damaged} repl.` : ""}</span></li>)}</ul>}
        </section>
      </div>
      {dialog}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}
