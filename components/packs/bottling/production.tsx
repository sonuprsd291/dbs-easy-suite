"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Check, Factory, Plus, Undo2, X } from "lucide-react";
import { EmptyState } from "@/components/ui/stat-card";
import { Chip, NoAccess, NumField, Page, PageHead, PlantSelect, RUN_STATUS, Toast, api, btnGhost, btnPrimary, card, downloadCsv, field, fmtDate, today, useConfirm, usePlant, usePlantMeta, type Meta } from "./shared";

type Run = { id: string; number: number; date: string; shift: string | null; locationId: string; orderId: string | null; productId: string; product: string; perBox: number; filled: number; loosePrev: number; rejected: number; test: number;
  boxes: number; looseLeft: number; sleeveWaste: number; capWaste: number; boxWaste: number; batchNo: string; status: string; notes: string | null; createdBy: string | null; by: string | null; approver: string | null; createdAt: string;
  maths: { good: number; maxBoxes: number; looseLeft: number; sleevePct: number; capPct: number; boxPct: number } };
type OrderLite = { id: string; ref: string; party: string; productId: string; status: string; locationId: string };
type Msg = { ok: boolean; text: string } | null;

export function ProductionPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const { meta } = usePlantMeta();
  const [rows, setRows] = useState<Run[] | null>(null);
  const [status, setStatus] = useState(sp.get("status") ?? "");
  const [form, setForm] = useState<Run | "new" | null>(sp.get("new") ? "new" : null);
  const [msg, setMsg] = useState<Msg>(null);
  const { confirm, dialog } = useConfirm();
  const load = () => api<{ runs: Run[] }>(`/api/bottling/runs${status ? `?status=${status}` : ""}`).then((r) => setRows(r.ok ? r.data.runs : []));
  useEffect(() => { void load(); }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  const focus = sp.get("run");
  if (!meta) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  if (!meta.sees.runs) return <NoAccess />;

  async function act(r: Run, action: "approve" | "reverse" | "discard") {
    if (action !== "approve" && !(await confirm({ title: action === "reverse" ? `Reverse run #${r.number}?` : `Discard run #${r.number}?`, body: action === "reverse" ? "Its material use and packed boxes are booked back. The entry and the reversal both stay in the history. Enter it again if it was wrong." : "It never reached stock.", action: action === "reverse" ? "Reverse" : "Discard", danger: true }))) return;
    const x = await api(`/api/bottling/runs/${r.id}`, { method: "PATCH", body: JSON.stringify({ action }) });
    setMsg(x.ok ? { ok: true, text: action === "approve" ? `Run #${r.number} approved: stock updated` : action === "reverse" ? "Reversed" : "Discarded" } : { ok: false, text: x.data.error ?? "Couldn't do that" });
    void load();
  }
  const exportCsv = () => downloadCsv("production.csv", [["Run", "Date", "Shift", "Product", "Batch", "Filled", "Loose prev", "Rejected", "Testing", "Boxes", "Loose left", "Sleeve waste", "Cap waste", "Box waste", "Sleeve %", "Cap %", "Box %", "Status", "By", "Approved by"],
    ...(rows ?? []).map((r) => [r.number, r.date, r.shift, r.product, r.batchNo, r.filled, r.loosePrev, r.rejected, r.test, r.boxes, r.looseLeft, r.sleeveWaste, r.capWaste, r.boxWaste, r.maths.sleevePct, r.maths.capPct, r.maths.boxPct, r.status, r.by, r.approver])]);

  return (
    <Page wide>
      <PageHead title="Production" sub="One entry per run or shift. Stock moves when the Plant Head approves it.">
        <button className={btnGhost} onClick={exportCsv} disabled={!rows?.length}>CSV</button>
        {meta.can.run && <button className={btnPrimary} onClick={() => setForm(form ? null : "new")}>{form ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />} {form ? "Close" : "Production entry"}</button>}
      </PageHead>
      {form && <RunForm meta={meta} initial={form === "new" ? null : form} onDone={(t) => { setForm(null); setMsg({ ok: true, text: t }); router.replace("/inventory/plant/production"); void load(); }} onCancel={() => setForm(null)} />}
      <div role="tablist" className="flex flex-wrap gap-1.5">
        {[["", "All"], ["pending", "Waiting for approval"], ["approved", "Approved"], ["reversed", "Reversed"]].map(([id, label]) => (
          <button key={id} role="tab" aria-selected={status === id} onClick={() => setStatus(id)} className={`h-8 px-3 rounded-full border text-sm ${status === id ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-muted"}`}>{label}</button>
        ))}
      </div>
      {rows === null ? <div className="skeleton h-64 rounded-2xl" /> : rows.length === 0 ? (
        <div className={card}><EmptyState icon={Factory} title="No production entries" text="Enter each run: bottles filled, boxes packed and wastage. Loose bottles carry forward to the next run of the same product." /></div>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const mine = r.createdBy === meta.me.id && Date.now() - Date.parse(r.createdAt) < meta.settings.editHours * 3600e3;
            return (
              <li key={r.id} className={`${card} p-4 ${focus === r.id ? "ring-2 ring-indigo-400" : ""}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold tabular-nums">#{r.number}</span><Chip s={r.status} map={RUN_STATUS} />
                  <span className="text-sm mr-auto">{r.product}</span>
                  <span className="text-xs font-mono text-muted-foreground">{r.batchNo}</span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">{fmtDate(r.date)}{r.shift ? ` · ${r.shift}` : ""} · {r.by ?? ""}{r.approver ? ` · approved by ${r.approver}` : ""}</p>
                <dl className="mt-2 grid grid-cols-3 sm:grid-cols-6 gap-2 text-sm">
                  <F l="Filled" v={r.filled} /><F l="Boxes" v={r.boxes} /><F l="Loose left" v={r.looseLeft} />
                  <F l="Sleeve waste" v={`${r.sleeveWaste} · ${r.maths.sleevePct}%`} warn={r.maths.sleevePct > meta.settings.wasteAlertPct} />
                  <F l="Cap waste" v={`${r.capWaste} · ${r.maths.capPct}%`} warn={r.maths.capPct > meta.settings.wasteAlertPct} />
                  <F l="Box waste" v={`${r.boxWaste} · ${r.maths.boxPct}%`} warn={r.maths.boxPct > meta.settings.wasteAlertPct} />
                </dl>
                {(r.rejected > 0 || r.test > 0 || r.loosePrev > 0) && <p className="text-xs text-muted-foreground mt-1">{[r.loosePrev && `${r.loosePrev} loose from before`, r.rejected && `${r.rejected} rejected`, r.test && `${r.test} for testing`].filter(Boolean).join(" · ")}</p>}
                {r.notes && <p className="text-xs text-muted-foreground mt-1">{r.notes}</p>}
                <div className="flex flex-wrap gap-2 mt-3">
                  {r.status === "pending" && meta.can.approve && <button className={btnPrimary} onClick={() => act(r, "approve")}><Check className="w-4 h-4" /> Approve</button>}
                  {r.status === "pending" && (meta.can.approve || mine) && <button className={btnGhost} onClick={() => setForm(r)}>Edit</button>}
                  {r.status === "pending" && (meta.can.approve || mine) && <button className={`${btnGhost} text-red-600`} onClick={() => act(r, "discard")}>Discard</button>}
                  {r.status === "approved" && meta.can.approve && <button className={btnGhost} onClick={() => act(r, "reverse")}><Undo2 className="w-4 h-4" /> Reverse</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {dialog}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

const F = ({ l, v, warn }: { l: string; v: React.ReactNode; warn?: boolean }) => <div><dt className="text-[11px] text-muted-foreground">{l}</dt><dd className={`font-medium tabular-nums ${warn ? "text-red-600" : ""}`}>{v}</dd></div>;

function RunForm({ meta, initial, onDone, onCancel }: { meta: Meta; initial: Run | null; onDone: (t: string) => void; onCancel: () => void }) {
  const [plant, setPlant] = usePlant(meta);
  const [orders, setOrders] = useState<OrderLite[]>([]);
  const [f, setF] = useState({ date: initial?.date ?? today(), shift: initial?.shift ?? "", orderId: initial?.orderId ?? "", productId: initial?.productId ?? "", filled: s(initial?.filled), rejected: s(initial?.rejected), test: s(initial?.test),
    boxes: s(initial?.boxes), sleeveWaste: s(initial?.sleeveWaste), capWaste: s(initial?.capWaste), boxWaste: s(initial?.boxWaste), notes: initial?.notes ?? "" });
  const [loosePrev, setLoosePrev] = useState(initial?.loosePrev ?? 0);
  const [boxesTouched, setBoxesTouched] = useState(!!initial);
  const [approve, setApprove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { if (initial) setPlant(initial.locationId); }, [initial]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void api<{ orders: OrderLite[] }>("/api/bottling/orders?status=open").then((r) => r.ok && setOrders(r.data.orders.filter((o) => o.status !== "draft"))); }, []);
  const productId = f.orderId ? orders.find((o) => o.id === f.orderId)?.productId ?? f.productId : f.productId;
  const product = meta.products.find((p) => p.id === productId);
  useEffect(() => { if (!initial && productId && plant) void api<{ loosePrev: number }>(`/api/bottling/runs?prefill=1&productId=${productId}&locationId=${plant}`).then((r) => r.ok && setLoosePrev(r.data.loosePrev)); }, [productId, plant, initial]);
  const n = (v: string) => Number(v || 0);
  const per = product?.perBox ?? 1;
  const good = loosePrev + n(f.filled) - n(f.rejected) - n(f.test);
  const maxBoxes = Math.max(0, Math.floor(good / per));
  const boxes = boxesTouched && f.boxes !== "" ? n(f.boxes) : maxBoxes;
  const loose = good - boxes * per;
  const pct = (w: number, u: number) => (u + w ? Math.round((w / (u + w)) * 10000) / 100 : 0);
  const sp = pct(n(f.sleeveWaste), n(f.filled)), cp = pct(n(f.capWaste), n(f.filled)), bp = pct(n(f.boxWaste), boxes);
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const plantOrders = useMemo(() => orders.filter((o) => !plant || o.locationId === plant), [orders, plant]);

  async function save() {
    setErr("");
    if (!product) { setErr("Choose the order, or the product for stock production"); return; }
    if (!n(f.filled)) { setErr("Enter the bottles filled"); return; }
    if (boxes > maxBoxes) { setErr(`${good} good bottles make at most ${maxBoxes} boxes`); return; }
    setBusy(true);
    const body = { ...f, productId, boxes: String(boxes), locationId: plant, approve };
    const r = await api<{ run: Run; error?: string }>(initial ? `/api/bottling/runs/${initial.id}` : "/api/bottling/runs", { method: initial ? "PATCH" : "POST", body: JSON.stringify(initial ? { action: "edit", ...body } : body) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't save"); return; }
    onDone(r.data.error ? `Saved as #${r.data.run.number}, but not approved: ${r.data.error}` : initial ? "Saved" : `Saved as #${r.data.run.number} · batch ${r.data.run.batchNo}${r.data.run.status === "approved" ? " · approved" : " · sent for approval"}`);
  }
  const warn = (p: number) => (p > meta.settings.wasteAlertPct ? "text-red-600 font-medium" : "text-muted-foreground");
  return (
    <section className={`${card} p-4 md:p-5 space-y-4`}>
      <h2 className="font-semibold">{initial ? `Edit run #${initial.number}` : "Production entry"}</h2>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {meta.plants.length > 1 && <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Plant</span><PlantSelect meta={meta} value={plant} onChange={setPlant} /></label>}
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Date</span><input type="date" className={`${field} h-11`} value={f.date} max={today()} onChange={(e) => set("date")(e.target.value)} /></label>
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Shift</span>
          <select className={`${field} h-11`} value={f.shift} onChange={(e) => set("shift")(e.target.value)}><option value="">–</option><option>Day</option><option>Night</option><option>General</option></select></label>
        <label className="block text-sm col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Order</span>
          <select className={`${field} h-11`} value={f.orderId} onChange={(e) => set("orderId")(e.target.value)}><option value="">Stock production (no order)</option>{plantOrders.map((o) => <option key={o.id} value={o.id}>{o.ref} · {o.party} · {meta.products.find((p) => p.id === o.productId)?.name}</option>)}</select></label>
        {!f.orderId && <label className="block text-sm col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Product</span>
          <select className={`${field} h-11`} value={f.productId} onChange={(e) => set("productId")(e.target.value)}><option value="">Choose…</option>{meta.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
      </div>
      {product && <p className="text-xs text-muted-foreground">{product.perBox} bottles per box · uses {[meta.materials.find((m) => m.itemId === product.sleeveItemId)?.name, meta.materials.find((m) => m.itemId === product.capItemId)?.name, meta.materials.find((m) => m.itemId === product.boxItemId)?.name].filter(Boolean).join(", ")}</p>}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <NumField label="Bottles filled" value={f.filled} onChange={set("filled")} />
        <NumField label="Loose from last run" value={String(loosePrev)} onChange={() => {}} auto disabled hint="Carried forward automatically" />
        <NumField label="Rejected bottles" value={f.rejected} onChange={set("rejected")} />
        <NumField label="Bottles for testing" value={f.test} onChange={set("test")} />
        <NumField label="Boxes packed" value={boxesTouched ? f.boxes : String(maxBoxes)} onChange={(v) => { setBoxesTouched(true); set("boxes")(v); }} hint={`Up to ${maxBoxes} from ${good} good bottles`} />
        <NumField label="Sleeve wastage" value={f.sleeveWaste} onChange={set("sleeveWaste")} hint={<span className={warn(sp)}>{sp}%</span>} />
        <NumField label="Cap wastage" value={f.capWaste} onChange={set("capWaste")} hint={<span className={warn(cp)}>{cp}%</span>} />
        <NumField label="Box wastage" value={f.boxWaste} onChange={set("boxWaste")} hint={<span className={warn(bp)}>{bp}%</span>} />
      </div>
      <div className={`rounded-xl px-4 py-3 text-sm flex flex-wrap gap-x-6 gap-y-1 ${loose < 0 || loose >= per ? "bg-red-500/10" : "bg-muted/50"}`}>
        <span>Good bottles <b className="tabular-nums">{good}</b></span><span>Boxes <b className="tabular-nums">{boxes}</b></span>
        <span>Loose left <b className={`tabular-nums ${loose < 0 ? "text-red-600" : ""}`}>{loose}</b>{loose >= per ? ` (that's ${Math.floor(loose / per)} more box${Math.floor(loose / per) === 1 ? "" : "es"})` : ""}</span>
      </div>
      <input className={field} placeholder="Notes (optional): stoppages, remarks…" value={f.notes} maxLength={500} onChange={(e) => set("notes")(e.target.value)} />
      {!initial && meta.can.approve && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={approve} onChange={(e) => setApprove(e.target.checked)} /> Approve it now (you&apos;re the Plant Head)</label>}
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <div className="flex gap-2"><button className={btnPrimary} disabled={busy} onClick={save}>{busy ? "Saving…" : initial ? "Save" : approve ? "Save and approve" : "Save for approval"}</button><button className={btnGhost} onClick={onCancel}>Cancel</button></div>
    </section>
  );
}
const s = (n?: number) => (n === undefined || n === null ? "" : String(n));
