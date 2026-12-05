"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { FileText, PackageCheck, Pencil, Plus, Trash2, Truck, Undo2, X } from "lucide-react";
import { EmptyState } from "@/components/ui/stat-card";
import { PhotoPicker, PhotoStrip, uploadPhoto, type Photo } from "./photos";
import { NoAccess, NumField, Page, PageHead, PlantSelect, Toast, api, btnGhost, btnPrimary, card, downloadCsv, field, fmtDate, today, useConfirm, usePlant, usePlantMeta, type Meta, termsOf, up, plural, rulesFor } from "./shared";
import { SelectField } from "./select";
import { EditHistory, useEditCounts } from "./history";
import { PickFields, emptyPick, pickDone, productOf, type Pick } from "./simple-pick";

type Msg = { ok: boolean; text: string } | null;
type Line = { itemId: string; received: string; rejected: string; lot: string; poLineId?: string; type: "" | "sleeve" | "cap" | "box"; brandId: string; sizeMl: string; capType: string; houseBox: boolean; perBox: string };
const NEW_LINE: Line = { itemId: "", received: "", rejected: "", lot: "", type: "", brandId: "", sizeMl: "", capType: "", houseBox: false, perBox: "" };
type Grn = { id: string; ref: string; date: string; locationId: string; vendorId: string; vendorName: string; invoiceNo: string; poId: string | null; status: string; by: string | null; fromClient: boolean; photos: Photo[]; lines: { itemId: string; name: string; received: number; rejected: number; lot: string | null }[] };
type PO = { id: string; ref: string; vendorId: string; status: string; locationId: string; lines: { id: string; itemId: string; name: string; qty: number; received: number }[] };

// ── Goods inward (GRN) ──────────────────────────────────────────────────────

export function InwardPage() {
  const { meta, refresh } = usePlantMeta();
  const [rows, setRows] = useState<Grn[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Grn | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const { confirm, dialog } = useConfirm();
  const load = () => api<{ grns: Grn[] }>("/api/bottling/grn").then((r) => setRows(r.ok ? r.data.grns : []));
  useEffect(() => { void load(); }, []);
  const edits = useEditCounts(meta, "grn", rows);
  if (!meta) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  if (!meta.sees.grn) return <NoAccess />;
  const T = termsOf(meta);
  async function reverse(g: Grn) {
    if (!(await confirm({ title: `Reverse ${g.ref}?`, body: "The stock it added comes back off. Enter it again if it was wrong.", action: "Reverse", danger: true }))) return;
    const r = await api(`/api/bottling/grn/${g.id}`, { method: "PATCH", body: "{}" });
    setMsg(r.ok ? { ok: true, text: "Reversed" } : { ok: false, text: r.data.error ?? "Couldn't reverse" }); void load();
  }
  return (
    <Page wide>
      <PageHead title="Goods inward" sub={`${plural(T.sleeve)}, ${plural(T.cap).toLowerCase()}, ${plural(T.box).toLowerCase()} and other material arriving from suppliers (GRN). Received by is whoever enters it.`}>
        <button data-phone-hide className={btnGhost} disabled={!rows?.length} onClick={() => downloadCsv("grn-register.csv", [["GRN", "Date", "Supplier", "Invoice", "Material", "Received", "Rejected", "Lot", "By", "Status"], ...(rows ?? []).flatMap((g) => g.lines.map((l) => [g.ref, g.date, g.vendorName, g.invoiceNo, l.name, l.received, l.rejected, l.lot, g.by, g.status]))])}>CSV</button>
        {meta.can.grn && <button data-phone-action={adding || editing ? undefined : "Goods receipt"} className={btnPrimary} onClick={() => setAdding((a) => !a)}>{adding ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />} {adding ? "Close" : "Goods receipt"}</button>}
      </PageHead>
      {editing && <GrnForm key={editing.id} meta={meta} initial={editing} onDone={(t) => { setEditing(null); setMsg({ ok: true, text: t }); void load(); void refresh(); }} onCancel={() => setEditing(null)} />}
      {adding && <GrnForm meta={meta} onDone={(t) => { setAdding(false); setMsg({ ok: true, text: t }); void load(); void refresh(); }} onCancel={() => setAdding(false)} />}
      {rows === null ? <div className="skeleton h-64 rounded-2xl" /> : rows.length === 0 ? <div className={card}><EmptyState icon={PackageCheck} title="No receipts yet" text="Every truck of material gets a goods receipt: supplier (or the client, for their own material), their invoice or challan number, and what came in. The same number can't be entered twice." /></div> : (
        <ul className="space-y-3">
          {rows.map((g) => (
            <li key={g.id} className={`${card} p-4 ${g.status === "reversed" ? "opacity-60" : ""}`}>
              <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{g.ref}</span>{g.status === "reversed" && <span className="text-xs text-muted-foreground">reversed</span>}
                <span className="text-sm mr-auto">{g.fromClient ? <><span className="rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 text-[10px] font-medium mr-1">Client&apos;s material</span>{g.vendorName} · challan {g.invoiceNo}</> : <>{g.vendorName} · invoice {g.invoiceNo}</>}</span><span className="text-xs text-muted-foreground">{fmtDate(g.date)}{g.by ? ` · ${g.by}` : ""}</span></div>
              <ul className="mt-2 text-sm divide-y">{g.lines.map((l) => <li key={l.itemId + (l.lot ?? "")} className="flex gap-2 py-1"><span className="mr-auto">{l.name}{l.lot ? <span className="text-xs text-muted-foreground"> · lot {l.lot}</span> : null}</span><span className="tabular-nums">{(l.received - l.rejected).toLocaleString("en-IN")}</span>{l.rejected ? <span className="text-xs text-red-600">{l.rejected} rejected</span> : null}</li>)}</ul>
              <PhotoStrip refType="grn" id={g.id} photos={g.photos ?? []} canAdd={meta.can.grn && g.status === "done"} onChanged={load} onError={(t) => setMsg({ ok: false, text: t })} />
              {meta.can.approve && g.status === "done" && !g.poId && <div className="mt-2 flex gap-4">
                <button className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" onClick={() => { setAdding(false); setEditing(g); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Pencil className="w-4 h-4" /> Edit</button>
                <button className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" onClick={() => reverse(g)}><Undo2 className="w-4 h-4" /> Reverse</button></div>}
              <EditHistory meta={meta} type="grn" id={g.id} count={edits[g.id]} />
            </li>
          ))}
        </ul>
      )}
      {dialog}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function GrnForm({ meta, initial, onDone, onCancel }: { meta: Meta; initial?: Grn; onDone: (t: string) => void; onCancel: () => void }) {
  const [plantPicked, setPlant] = usePlant(meta);
  const plant = initial?.locationId ?? plantPicked;
  const [date, setDate] = useState(initial?.date ?? today());
  const [vendorId, setVendorId] = useState(initial && !initial.fromClient ? initial.vendorId : "");
  const [client, setClient] = useState<string | null>(initial?.fromClient ? initial.vendorName : null);
  const [photos, setPhotos] = useState<{ kind: string; file: File }[]>([]);
  const [invoiceNo, setInvoiceNo] = useState(initial?.invoiceNo ?? "");
  const [dupFound, setDup] = useState(false);
  const [pos, setPos] = useState<PO[]>([]);
  const [poId, setPoId] = useState("");
  const [lines, setLines] = useState<Line[]>(initial ? initial.lines.map((l) => ({ ...NEW_LINE, itemId: l.itemId, received: String(l.received), rejected: l.rejected ? String(l.rejected) : "", lot: l.lot ?? "" })) : [{ ...NEW_LINE }]);
  const simple = meta.settings.simple && client === null;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { void api<{ orders: PO[] }>("/api/inventory/purchases?status=open").then((r) => r.ok && setPos(r.data.orders.filter((p) => p.status === "ordered" || p.status === "partial"))); }, []);
  const vid = client !== null ? (client ? `client:${client.toLowerCase()}` : "") : vendorId;
  // Editing: its own invoice number isn't a duplicate
  const dup = dupFound && !(initial && initial.vendorId === vid && initial.invoiceNo.toLowerCase() === invoiceNo.trim().toLowerCase());
  useEffect(() => { if (!vid || !invoiceNo.trim()) { setDup(false); return; } const t = setTimeout(() => void api<{ duplicate: boolean }>(`/api/bottling/grn?check=${encodeURIComponent(invoiceNo.trim())}&vendorId=${encodeURIComponent(vid)}`).then((r) => setDup(!!r.data.duplicate)), 300); return () => clearTimeout(t); }, [vid, invoiceNo]);
  const owner = (m: Meta["materials"][number]) => (m.clientSupplied ? meta.brands.find((b) => b.id === m.brandId)?.party?.trim().toLowerCase() ?? "" : null);
  const mats = meta.materials.filter((m) => (client !== null ? owner(m) === (client ?? "").toLowerCase() && !!client : !m.clientSupplied));
  const vendorPos = pos.filter((p) => p.vendorId === vendorId && (!plant || p.locationId === plant));
  function pickPo(id: string) {
    setPoId(id);
    const po = pos.find((p) => p.id === id);
    if (po) setLines(po.lines.filter((l) => l.qty > l.received).map((l) => ({ ...NEW_LINE, itemId: l.itemId, received: String(Math.max(0, l.qty - l.received)), poLineId: l.id })));
  }
  const upd = (i: number, k: string, v: string | boolean) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  async function save() {
    setBusy(true); setErr("");
    const r = await api<{ grn: { id: string; ref: string } }>(initial ? `/api/bottling/grn/${initial.id}` : "/api/bottling/grn", { method: initial ? "PUT" : "POST", body: JSON.stringify({ date, locationId: plant, ...(client !== null ? { client } : { vendorId }), invoiceNo, poId: client !== null ? null : poId || null,
      lines: lines.filter((l) => (l.itemId || l.type) && Number(l.received) > 0).map((l) => ({ ...(l.itemId ? { itemId: l.itemId } : { type: l.type, brandId: l.brandId, sizeMl: Number(l.sizeMl), capType: l.capType, houseBox: l.houseBox, perBox: Number(l.perBox) || undefined }), received: Number(l.received), rejected: Number(l.rejected || 0), lot: l.lot || null, poLineId: l.poLineId ?? null })) }) });
    if (!r.ok) { setBusy(false); setErr(r.data.error ?? "Couldn't save"); return; }
    let failed = 0;
    for (const p of photos) if (await uploadPhoto("grn", r.data.grn.id, p.kind, p.file)) failed++;
    setBusy(false);
    onDone(initial ? `${r.data.grn.ref} changed: stock corrected` : `${r.data.grn.ref} saved: stock updated${failed ? ` (${failed} photo${failed > 1 ? "s" : ""} didn't upload: add again from the list)` : ""}`);
  }
  return (
    <section data-phone-nofab className={`${card} p-4 md:p-5 space-y-4`}>
      <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold mr-auto">{initial ? `Edit ${initial.ref}` : "Goods receipt"}</h2>
        {!initial && meta.materials.some((m) => m.clientSupplied) && <div role="radiogroup" aria-label="From" className="inline-flex rounded-lg border p-0.5 text-sm">
          {([["Supplier", null], ["Client's material", ""]] as const).map(([l, v]) => <button key={l} role="radio" aria-checked={(client === null) === (v === null)} className={`px-3 h-8 rounded-md ${(client === null) === (v === null) ? "bg-indigo-600 text-white" : ""}`} onClick={() => { setClient(v); setPoId(""); setLines([{ ...NEW_LINE }]); }}>{l}</button>)}
        </div>}</div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {meta.plants.length > 1 && !initial && <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Plant</span><PlantSelect meta={meta} value={plant} onChange={setPlant} /></label>}
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Date</span><input type="date" className={`${field} h-11`} value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></label>
        {client === null ? (
          <label className="block text-sm col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Supplier</span>
            <SelectField className={`${field} h-11`} value={vendorId} onChange={(e) => { setVendorId(e.target.value); setPoId(""); }}><option value="">Choose…</option>{meta.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField></label>
        ) : (
          <label className="block text-sm col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Client (their own material)</span>
            <SelectField className={`${field} h-11`} value={client} onChange={(e) => { setClient(e.target.value); setLines([{ ...NEW_LINE }]); }}><option value="">Choose…</option>{meta.clients.map((c) => <option key={c} value={c}>{c}</option>)}</SelectField></label>
        )}
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">{client === null ? "Supplier invoice no." : "Client's challan no."}</span><input className={`${field} h-11 ${dup ? "border-red-500" : ""}`} value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} />
          {dup && <span className="text-[11px] text-red-600">Already received</span>}</label>
        {!initial && client === null && vendorPos.length > 0 && <label className="block text-sm col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Against purchase order</span>
          <SelectField className={`${field} h-11`} value={poId} onChange={(e) => pickPo(e.target.value)}><option value="">None</option>{vendorPos.map((p) => <option key={p.id} value={p.id}>{p.ref}</option>)}</SelectField></label>}
      </div>
      <ul className="space-y-2">
        {lines.map((l, i) => (
          <li key={i} className={`rounded-xl border p-3 grid grid-cols-2 gap-2 items-end ${simple && !l.itemId ? "sm:grid-cols-[1fr_1.5fr_1fr_1fr_1fr_auto]" : simple ? "sm:grid-cols-[2fr_1fr_1fr_auto]" : "sm:grid-cols-[2fr_1fr_1fr_1fr_auto]"}`}>
            {simple && !l.itemId ? <SimpleLine meta={meta} plant={plant} l={l} set={(x) => setLines((ls) => ls.map((y, j) => (j === i ? { ...y, ...x } : y)))} /> : <label className="block text-sm col-span-2 sm:col-span-1"><span className="block text-xs font-medium text-muted-foreground mb-1">Material</span>
              <SelectField className={`${field} h-11`} value={l.itemId} disabled={!!poId} onChange={(e) => upd(i, "itemId", e.target.value)}><option value="">Choose…</option>
                {(["sleeve", "cap", "box", "other"] as const).map((k) => <optgroup key={k} label={{ sleeve: plural(termsOf(meta).sleeve), cap: plural(termsOf(meta).cap), box: plural(termsOf(meta).box), other: "Other" }[k]}>{mats.filter((m) => m.kind === k).map((m) => <option key={m.itemId} value={m.itemId}>{m.name}</option>)}</optgroup>)}</SelectField></label>}
            <NumField label="Received" value={l.received} onChange={(v) => upd(i, "received", v)} />
            <NumField label="Rejected" value={l.rejected} onChange={(v) => upd(i, "rejected", v)} />
            {!simple && <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Lot no.{meta.settings.lots ? "" : " (optional)"}</span><input className={`${field} h-11`} value={l.lot} onChange={(e) => upd(i, "lot", e.target.value)} /></label>}
            {!poId && lines.length > 1 ? <button aria-label="Remove line" className="p-2 text-muted-foreground" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 className="w-4 h-4" /></button> : <span />}
          </li>
        ))}
      </ul>
      {!poId && <button className="inline-flex items-center gap-1 text-sm text-indigo-600" onClick={() => setLines([...lines, { ...NEW_LINE }])}><Plus className="w-4 h-4" /> Another material</button>}
      {!initial && <div><p className="text-xs font-medium text-muted-foreground mb-1.5">Photos (optional)</p><PhotoPicker refType="grn" value={photos} onChange={setPhotos} /></div>}
      {initial && <p className="text-xs text-amber-700 dark:text-amber-300">Saving corrects the stock by the difference only. The change is recorded.</p>}
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <div className="flex gap-2"><button className={btnPrimary} disabled={busy || dup || !vid || !invoiceNo.trim()} onClick={save}>{busy ? "Saving…" : initial ? "Save changes" : "Save receipt"}</button><button className={btnGhost} onClick={onCancel}>Cancel</button></div>
    </section>
  );
}

/** Simple mode: say what came in the way the sheet does: sleeve (brand + size), cap (cap type) or box (whose + size) */
const L = ({ label, children }: { label: string; children: React.ReactNode }) => <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">{label}</span>{children}</label>;
function SimpleLine({ meta, plant, l, set }: { meta: Meta; plant: string; l: Line; set: (x: Partial<Line>) => void }) {
  const T = termsOf(meta), R = rulesFor(meta, plant);
  const brandSel = (label: string, house: boolean) => <L label={label}><SelectField className={`${field} h-11`} value={house && l.houseBox ? "house" : l.brandId} onChange={(e) => set({ houseBox: house && e.target.value === "house", brandId: e.target.value === "house" ? "" : e.target.value })}>
    <option value="">Choose…</option>{house && <option value="house">House {T.box.toLowerCase()}</option>}{meta.brands.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</SelectField></L>;
  const size = <L label="Size"><SelectField className={`${field} h-11`} value={l.sizeMl} onChange={(e) => set({ sizeMl: e.target.value })}><option value="">Choose…</option>{R.sizes.map((s) => <option key={s} value={s}>{s} {T.sizeUnit}</option>)}</SelectField></L>;
  return <>
    <L label="Material"><SelectField className={`${field} h-11`} value={l.type} onChange={(e) => set({ type: e.target.value as Line["type"] })}><option value="">Choose…</option><option value="sleeve">{T.sleeve}</option><option value="cap">{T.cap}</option><option value="box">{T.box}</option></SelectField></L>
    {l.type === "cap" ? <L label={T.capType}><SelectField className={`${field} h-11`} value={l.capType} onChange={(e) => set({ capType: e.target.value })}><option value="">Choose…</option>{R.capTypes.map((c) => <option key={c}>{c}</option>)}</SelectField></L>
      : l.type ? <div className={`grid gap-2 ${l.type === "box" && R.perBoxes.length > 1 ? "grid-cols-3" : "grid-cols-2"}`}>{brandSel(l.type === "box" ? `Whose ${T.box.toLowerCase()}` : "Brand", l.type === "box")}{size}
        {l.type === "box" && R.perBoxes.length > 1 && <L label={`Per ${T.pack}`}><SelectField className={`${field} h-11`} value={l.perBox || String(R.perBox)} onChange={(e) => set({ perBox: e.target.value })}>{R.perBoxes.map((n) => <option key={n} value={n}>{n}</option>)}</SelectField></L>}</div> : <span />}
  </>;
}

// ── Dispatch ────────────────────────────────────────────────────────────────

type Disp = { id: string; challan: string; date: string; locationId: string; orderId: string | null; order: string | null; party: string | null; productId: string; product: string; perBox: number; boxes: number; damaged: number;
  vehicle: string | null; driver: string | null; deliverTo: string | null; invoiceNo: string | null; invoiceId: string | null; status: string; photos: Photo[] };
type OrderLite = { id: string; ref: string; party: string; productId: string; status: string; locationId: string; deliverTo: string | null; bottles: number; track: { orderedBoxes: number; dispatched: number; packed: number } };

export function DispatchPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const { meta } = usePlantMeta();
  const [rows, setRows] = useState<Disp[] | null>(null);
  const [adding, setAdding] = useState(!!sp.get("new"));
  const [msg, setMsg] = useState<Msg>(null);
  const { confirm, dialog } = useConfirm();
  const [editing, setEditing] = useState("");
  const load = () => api<{ dispatches: Disp[] }>("/api/bottling/dispatch").then((r) => setRows(r.ok ? r.data.dispatches : []));
  useEffect(() => { void load(); }, []);
  const edits = useEditCounts(meta, "dispatch", rows);
  if (!meta) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  if (!meta.sees.dispatch) return <NoAccess />;
  const T = termsOf(meta);
  async function act(x: Disp, action: "reverse" | "invoice") {
    if (action === "reverse" && !(await confirm({ title: `Reverse ${x.challan}?`, body: `The ${T.packs} go back into finished stock.`, action: "Reverse", danger: true }))) return;
    const r = await api<{ number?: string; invoiceId?: string }>(`/api/bottling/dispatch/${x.id}`, { method: "PATCH", body: JSON.stringify({ action }) });
    setMsg(r.ok ? { ok: true, text: action === "invoice" ? `Draft invoice ${r.data.number} made in Billing` : "Reversed" } : { ok: false, text: r.data.error ?? "Couldn't do that" }); void load();
  }
  return (
    <Page wide>
      <PageHead title="Dispatch" sub={`${up(T.packs)} going out against an order. Never more than finished stock; oldest batches first.`}>
        <button data-phone-hide className={btnGhost} disabled={!rows?.length} onClick={() => downloadCsv("dispatch-register.csv", [["Challan", "Date", "Order", "Party", "Product", up(T.packs), up(T.units), `Replacement ${T.packs}`, "Vehicle", "Driver", "Deliver to", "Invoice", "Status"], ...(rows ?? []).map((x) => [x.challan, x.date, x.order, x.party, x.product, x.boxes, x.boxes * x.perBox, x.damaged, x.vehicle, x.driver, x.deliverTo, x.invoiceNo, x.status])])}>CSV</button>
        {meta.can.dispatch && <button data-phone-action={adding || editing ? undefined : "New dispatch"} className={btnPrimary} onClick={() => setAdding((a) => !a)}>{adding ? <X className="w-4 h-4" /> : <Truck className="w-4 h-4" />} {adding ? "Close" : "New dispatch"}</button>}
      </PageHead>
      {adding && <DispatchForm meta={meta} orderId={sp.get("order") ?? ""} onDone={(t) => { setAdding(false); setMsg({ ok: true, text: t }); router.replace("/inventory/plant/dispatch"); void load(); }} onCancel={() => setAdding(false)} />}
      {rows === null ? <div className="skeleton h-64 rounded-2xl" /> : rows.length === 0 ? <div className={card}><EmptyState icon={Truck} title="No dispatches yet" text="Each truck gets a delivery challan number automatically." /></div> : (
        <ul className={`${card} divide-y`}>
          {rows.map((x) => (
            <li key={x.id} className={`px-4 py-3 ${x.status === "reversed" ? "opacity-60" : ""}`}>
              <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{x.challan}</span>{x.status === "reversed" && <span className="text-xs text-muted-foreground">reversed</span>}
                <span className="text-sm mr-auto">{x.party ?? ""} · {x.product}</span><span className="tabular-nums font-medium">{x.boxes} {x.boxes === 1 ? T.pack : T.packs}</span>{x.damaged ? <span className="text-xs text-muted-foreground">+{x.damaged} replacement</span> : null}</div>
              <p className="text-xs text-muted-foreground mt-0.5">{fmtDate(x.date)}{x.order ? <> · <Link className="hover:underline" href={`/inventory/plant/orders/${x.orderId}`}>{x.order}</Link></> : null}{x.vehicle ? ` · ${x.vehicle}` : ""}{x.driver ? ` · ${x.driver}` : ""}{x.deliverTo ? ` · ${x.deliverTo}` : ""}</p>
              <div className="flex flex-wrap gap-3 mt-1.5 text-sm">
                {x.invoiceId ? <Link href={`/invoicing/invoices/${x.invoiceId}`} className="inline-flex items-center gap-1 text-indigo-600 hover:underline"><FileText className="w-3.5 h-3.5" /> {x.invoiceNo}</Link> : x.invoiceNo ? <span className="text-muted-foreground">Invoice {x.invoiceNo}</span> : null}
                {x.status === "done" && !x.invoiceId && meta.can.invoice && x.boxes > 0 && <button className="text-indigo-600 hover:underline" onClick={() => act(x, "invoice")}>Make invoice</button>}
                {x.status === "done" && meta.can.approve && <button className="text-muted-foreground hover:text-foreground" onClick={() => setEditing(editing === x.id ? "" : x.id)}>Edit</button>}
                {x.status === "done" && meta.can.approve && <button className="text-muted-foreground hover:text-foreground" onClick={() => act(x, "reverse")}>Reverse</button>}
              </div>
              {editing === x.id && <DispatchEdit meta={meta} x={x} onDone={(t) => { setEditing(""); setMsg({ ok: true, text: t }); void load(); }} onCancel={() => setEditing("")} />}
              <EditHistory meta={meta} type="dispatch" id={x.id} count={edits[x.id]} />
              <PhotoStrip refType="disp" id={x.id} photos={x.photos ?? []} canAdd={meta.can.dispatch && x.status === "done"} onChanged={load} onError={(t) => setMsg({ ok: false, text: t })} />
            </li>
          ))}
        </ul>
      )}
      {dialog}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function DispatchForm({ meta, orderId, onDone, onCancel }: { meta: Meta; orderId: string; onDone: (t: string) => void; onCancel: () => void }) {
  const [plant, setPlant] = usePlant(meta);
  const [orders, setOrders] = useState<OrderLite[]>([]);
  const [fg, setFg] = useState<Record<string, number>>({});
  const [f, setF] = useState({ orderId, productId: "", date: today(), boxes: "", damaged: "", vehicle: "", driver: "", deliverTo: "", invoiceNo: "" });
  const [photos, setPhotos] = useState<{ kind: string; file: File }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const T = termsOf(meta);
  useEffect(() => { void api<{ orders: OrderLite[] }>("/api/bottling/orders?status=open").then((r) => r.ok && setOrders(r.data.orders.filter((o) => ["production", "packed", "part_dispatched", "ready", "confirmed"].includes(o.status)))); }, []);
  useEffect(() => { void api<{ items: { id: string; byLocation: Record<string, number> }[] }>("/api/inventory/items").then((r) => r.ok && setFg(Object.fromEntries(r.data.items.map((i) => [i.id, i.byLocation[plant] ?? 0])))); }, [plant]);
  const o = orders.find((x) => x.id === f.orderId);
  const simple = meta.settings.simple;
  // Simple mode: dispatch is entered in pieces (bottles), the boxes are worked out from them
  const [pcs, setPcs] = useState({ out: "", damaged: "" });
  useEffect(() => { if (o) { const per = meta.products.find((p) => p.id === o.productId)?.perBox ?? 1; const left = Math.max(0, o.track.orderedBoxes - o.track.dispatched);
    setPlant(o.locationId); setF((x) => ({ ...x, deliverTo: x.deliverTo || o.deliverTo || "", boxes: x.boxes || String(left) }));
    setPcs((x) => ({ ...x, out: x.out || String(Math.min(left * per, Math.max(0, Math.floor((o.bottles - o.track.dispatched * per) / per) * per))) })); } }, [o?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [pick, setPick] = useState<Pick>(emptyPick);
  const product = o ? meta.products.find((p) => p.id === o.productId) : simple ? productOf(meta, pick, plant) : meta.products.find((p) => p.id === f.productId);
  const per = product?.perBox ?? 0;
  const outBoxes = simple ? (per ? Number(pcs.out || 0) / per : 0) : Number(f.boxes || 0);
  const dmgBoxes = simple ? (per ? Number(pcs.damaged || 0) / per : 0) : Number(f.damaged || 0);
  const whole = Number.isInteger(outBoxes) && Number.isInteger(dmgBoxes);
  const have = product ? fg[product.itemId] ?? 0 : 0;
  const want = outBoxes + dmgBoxes;
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const plantOrders = useMemo(() => orders.filter((x) => !plant || x.locationId === plant), [orders, plant]);
  async function save() {
    setBusy(true); setErr("");
    const r = await api<{ dispatch: { id: string; challan: string } }>("/api/bottling/dispatch", { method: "POST", body: JSON.stringify({ ...f, locationId: plant, productId: product?.id, boxes: outBoxes, damaged: dmgBoxes }) });
    if (!r.ok) { setBusy(false); setErr(r.data.error ?? "Couldn't save"); return; }
    let failed = 0;
    for (const p of photos) if (await uploadPhoto("disp", r.data.dispatch.id, p.kind, p.file)) failed++;
    setBusy(false);
    onDone(`Dispatched: challan ${r.data.dispatch.challan}${failed ? ` (${failed} photo${failed > 1 ? "s" : ""} didn't upload: add again from the list)` : ""}`);
  }
  return (
    <section data-phone-nofab className={`${card} p-4 md:p-5 space-y-4`}>
      <h2 className="font-semibold">New dispatch</h2>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {meta.plants.length > 1 && <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Plant</span><PlantSelect meta={meta} value={plant} onChange={setPlant} /></label>}
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Date</span><input type="date" className={`${field} h-11`} value={f.date} max={today()} onChange={(e) => set("date")(e.target.value)} /></label>
        <label className="block text-sm col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Order</span>
          <SelectField className={`${field} h-11`} value={f.orderId} onChange={(e) => set("orderId")(e.target.value)}><option value="">No order</option>{plantOrders.map((x) => <option key={x.id} value={x.id}>{x.ref} · {x.party} · {meta.products.find((p) => p.id === x.productId)?.name}</option>)}</SelectField></label>
        {!f.orderId && simple && <PickFields meta={meta} plant={plant} value={pick} onChange={setPick} />}
        {!f.orderId && !simple && <label className="block text-sm col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Product</span>
          <SelectField className={`${field} h-11`} value={f.productId} onChange={(e) => set("productId")(e.target.value)}><option value="">Choose…</option>{meta.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</SelectField></label>}
        {simple ? <>
          <NumField label={`${up(T.units)} dispatched`} value={pcs.out} onChange={(v) => setPcs({ ...pcs, out: v })} hint={product ? <span className={Number.isInteger(outBoxes) ? "" : "text-red-600"}>{Number.isInteger(outBoxes) ? `= ${outBoxes} ${T.packs}` : `Not whole ${T.packs} of ${per}: ${Math.floor(outBoxes) * per} or ${Math.ceil(outBoxes) * per}`} · {have} {T.packs} ({have * per} {T.units}) in stock</span> : undefined} />
          <NumField label={`Damaged / replacement ${T.units}`} value={pcs.damaged} onChange={(v) => setPcs({ ...pcs, damaged: v })} hint={product && Number(pcs.damaged || 0) ? `= ${Number.isInteger(dmgBoxes) ? dmgBoxes : dmgBoxes.toFixed(2)} ${T.packs}` : undefined} />
        </> : <>
        <NumField label={`${up(T.packs)} dispatched`} value={f.boxes} onChange={set("boxes")} hint={product ? `${have} ${T.packs} in stock · ${Number(f.boxes || 0) * product.perBox} ${T.units}` : undefined} />
        <NumField label={`Damaged / replacement ${T.packs}`} value={f.damaged} onChange={set("damaged")} /></>}
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Vehicle no.</span><input className={`${field} h-11 uppercase`} value={f.vehicle} onChange={(e) => set("vehicle")(e.target.value)} /></label>
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Driver</span><input className={`${field} h-11`} value={f.driver} onChange={(e) => set("driver")(e.target.value)} /></label>
        <label className="block text-sm col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Deliver to</span><input className={`${field} h-11`} value={f.deliverTo} onChange={(e) => set("deliverTo")(e.target.value)} /></label>
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Invoice no. (if made elsewhere)</span><input className={`${field} h-11`} value={f.invoiceNo} onChange={(e) => set("invoiceNo")(e.target.value)} /></label>
      </div>
      <div><p className="text-xs font-medium text-muted-foreground mb-1.5">Photos (optional)</p><PhotoPicker refType="disp" value={photos} onChange={setPhotos} /></div>
      {simple && !f.orderId && pickDone(pick) && !product && <p className="text-sm text-red-600">Nothing like this has been made yet, so there&apos;s nothing to dispatch.</p>}
      {product && want > have && <p className="text-sm text-red-600">Only {have} {T.packs} of {product.name} in finished stock here. Dispatch can&apos;t be more than that.</p>}
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <div className="flex gap-2"><button className={btnPrimary} disabled={busy || !product || !want || !whole || want > have} onClick={save}>{busy ? "Saving…" : "Save dispatch"}</button><button className={btnGhost} onClick={onCancel}>Cancel</button></div>
    </section>
  );
}

/** Change a dispatch (Plant Head): in simple mode the quantity is in pieces, like a new dispatch */
function DispatchEdit({ meta, x, onDone, onCancel }: { meta: Meta; x: Disp; onDone: (t: string) => void; onCancel: () => void }) {
  const T = termsOf(meta), simple = meta.settings.simple, per = x.perBox || 1;
  const [f, setF] = useState({ date: x.date, out: String(simple ? x.boxes * per : x.boxes), damaged: x.damaged ? String(simple ? x.damaged * per : x.damaged) : "", vehicle: x.vehicle ?? "", driver: x.driver ?? "", deliverTo: x.deliverTo ?? "", invoiceNo: x.invoiceNo ?? "" });
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const boxes = simple ? Number(f.out || 0) / per : Number(f.out || 0), damaged = simple ? Number(f.damaged || 0) / per : Number(f.damaged || 0);
  const whole = Number.isInteger(boxes) && Number.isInteger(damaged);
  async function save() {
    setBusy(true); setErr("");
    const r = await api(`/api/bottling/dispatch/${x.id}`, { method: "PATCH", body: JSON.stringify({ action: "edit", date: f.date, boxes, damaged, vehicle: f.vehicle, driver: f.driver, deliverTo: f.deliverTo, invoiceNo: f.invoiceNo }) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't save"); return; }
    onDone(`${x.challan} changed: stock corrected`);
  }
  const unit = simple ? T.units : T.packs;
  return (
    <div data-phone-nofab className="mt-3 rounded-xl border p-3 space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Date</span><input type="date" className={`${field} h-11`} value={f.date} max={today()} onChange={(e) => set("date")(e.target.value)} /></label>
        <NumField label={`${up(unit)} dispatched`} value={f.out} onChange={set("out")} hint={simple ? (Number.isInteger(boxes) ? `= ${boxes} ${T.packs}` : <span className="text-red-600">Not whole {T.packs} of {per}</span>) : undefined} />
        <NumField label={`Damaged / replacement ${unit}`} value={f.damaged} onChange={set("damaged")} hint={simple && f.damaged ? (Number.isInteger(damaged) ? `= ${damaged} ${T.packs}` : <span className="text-red-600">Not whole {T.packs}</span>) : undefined} />
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Invoice no.</span><input className={`${field} h-11`} value={f.invoiceNo} onChange={(e) => set("invoiceNo")(e.target.value)} /></label>
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Vehicle no.</span><input className={`${field} h-11`} value={f.vehicle} onChange={(e) => set("vehicle")(e.target.value)} /></label>
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Driver</span><input className={`${field} h-11`} value={f.driver} onChange={(e) => set("driver")(e.target.value)} /></label>
        <label className="block text-sm col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Deliver to</span><input className={`${field} h-11`} value={f.deliverTo} onChange={(e) => set("deliverTo")(e.target.value)} /></label>
      </div>
      <p className="text-xs text-amber-700 dark:text-amber-300">Saving corrects the stock by the difference only. The change is recorded.</p>
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <div className="flex gap-2"><button className={btnPrimary} disabled={busy || !whole || boxes + damaged <= 0} onClick={save}>{busy ? "Saving…" : "Save changes"}</button><button className={btnGhost} onClick={onCancel}>Cancel</button></div>
    </div>
  );
}
