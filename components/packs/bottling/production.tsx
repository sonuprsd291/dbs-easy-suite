"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Check, Factory, Plus, ShieldCheck, ShieldX, Undo2, X } from "lucide-react";
import { EmptyState } from "@/components/ui/stat-card";
import { Chip, NoAccess, NumField, Page, PageHead, PlantSelect, RUN_STATUS, Toast, api, btnGhost, btnPrimary, card, downloadCsv, field, fmtDate, termsOf, today, up, useConfirm, usePlant, usePlantMeta, rulesFor, type Meta } from "./shared";
import { SelectField } from "./select";
import { EditHistory, useEditCounts } from "./history";
import { PickFields, emptyPick, pickBody, pickDone, pickOf, productOf, type Pick } from "./simple-pick";

type Run = { id: string; number: number; date: string; shift: string | null; locationId: string; orderId: string | null; productId: string; product: string; perBox: number; filled: number; loosePrev: number; rejected: number; test: number;
  boxes: number; looseLeft: number; sleeveWaste: number; capWaste: number; boxWaste: number; extraWaste: string | null; qc: "pass" | "fail" | null; qcNote: string | null; qcBy: string | null; batchNo: string; status: string; notes: string | null; createdBy: string | null; by: string | null; approver: string | null; createdAt: string;
  maths: { good: number; maxBoxes: number; looseLeft: number; sleevePct: number; capPct: number; boxPct: number } };
type OrderLite = { id: string; ref: string; party: string; productId: string; status: string; locationId: string };
type Msg = { ok: boolean; text: string } | null;

export function ProductionPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const { meta, refresh } = usePlantMeta();
  const [rows, setRows] = useState<Run[] | null>(null);
  const [status, setStatus] = useState(sp.get("status") ?? "");
  const [form, setForm] = useState<Run | "new" | null>(sp.get("new") ? "new" : null);
  const [msg, setMsg] = useState<Msg>(null);
  const [failing, setFailing] = useState<{ id: string; note: string } | null>(null);
  const { confirm, dialog } = useConfirm();
  const load = () => api<{ runs: Run[] }>(`/api/bottling/runs${status ? `?status=${status}` : ""}`).then((r) => setRows(r.ok ? r.data.runs : []));
  useEffect(() => { void load(); }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  const edits = useEditCounts(meta, "run", rows);
  const focus = sp.get("run");
  if (!meta) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  if (!meta.sees.runs) return <NoAccess />;
  const t = termsOf(meta);
  const mat = (id: string) => meta.materials.find((m) => m.itemId === id)?.name ?? "";
  async function qc(r: Run, result: "pass" | "fail", note: string | null = null) {
    const x = await api(`/api/bottling/runs/${r.id}`, { method: "PATCH", body: JSON.stringify({ action: "qc", result, note }) });
    setMsg(x.ok ? { ok: true, text: result === "pass" ? `Batch ${r.batchNo} passed: ready for approval` : `Batch ${r.batchNo} marked failed` } : { ok: false, text: x.data.error ?? "Couldn't save" });
    if (x.ok) setFailing(null);
    void load();
  }

  async function act(r: Run, action: "approve" | "reverse" | "discard") {
    if (action !== "approve" && !(await confirm({ title: action === "reverse" ? `Reverse run #${r.number}?` : `Discard run #${r.number}?`, body: action === "reverse" ? `Its material use and packed ${t.packs} are booked back. The entry and the reversal both stay in the history. Enter it again if it was wrong.` : "It never reached stock.", action: action === "reverse" ? "Reverse" : "Discard", danger: true }))) return;
    const x = await api(`/api/bottling/runs/${r.id}`, { method: "PATCH", body: JSON.stringify({ action }) });
    setMsg(x.ok ? { ok: true, text: action === "approve" ? `Run #${r.number} approved: stock updated` : action === "reverse" ? "Reversed" : "Discarded" } : { ok: false, text: x.data.error ?? "Couldn't do that" });
    void load();
  }
  const exportCsv = () => downloadCsv("production.csv", [["Run", "Date", "Shift", "Product", "Batch", up(t.filled), "Loose prev", "Rejected", "Testing", up(t.packs), "Loose left", `${t.sleeve} waste`, `${t.cap} waste`, `${t.box} waste`, `${t.sleeve} %`, `${t.cap} %`, `${t.box} %`, "QC", "Status", "By", "Approved by"],
    ...(rows ?? []).map((r) => [r.number, r.date, r.shift, r.product, r.batchNo, r.filled, r.loosePrev, r.rejected, r.test, r.boxes, r.looseLeft, r.sleeveWaste, r.capWaste, r.boxWaste, r.maths.sleevePct, r.maths.capPct, r.maths.boxPct, r.qc ?? "", r.status, r.by, r.approver])]);

  return (
    <Page wide>
      <PageHead title="Production" sub={`One entry per run or shift. Stock moves when the Plant Head approves it${meta.settings.qc ? ", after the quality check" : ""}.`}>
        <button data-phone-hide className={btnGhost} onClick={exportCsv} disabled={!rows?.length}>CSV</button>
        {meta.can.run && <button data-phone-action={form ? undefined : "Production entry"} className={btnPrimary} onClick={() => setForm(form ? null : "new")}>{form ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />} {form ? "Close" : "Production entry"}</button>}
      </PageHead>
      {form && <RunForm meta={meta} initial={form === "new" ? null : form} onDone={(t) => { setForm(null); setMsg({ ok: true, text: t }); void refresh(); router.replace("/inventory/plant/production"); void load(); }} onCancel={() => setForm(null)} />}
      <div role="tablist" className="flex flex-wrap gap-1.5">
        {[["", "All"], ["pending", "Waiting for approval"], ["approved", "Approved"], ["reversed", "Reversed"]].map(([id, label]) => (
          <button key={id} role="tab" aria-selected={status === id} onClick={() => setStatus(id)} className={`h-8 px-3 rounded-full border text-sm ${status === id ? "bg-indigo-600 text-white border-indigo-600" : "bg-card hover:bg-muted"}`}>{label}</button>
        ))}
      </div>
      {rows === null ? <div className="skeleton h-64 rounded-2xl" /> : rows.length === 0 ? (
        <div className={card}><EmptyState icon={Factory} title="No production entries" text={`Enter each run: ${t.units} ${t.filled}, ${t.packs} packed and wastage. Loose ${t.units} carry forward to the next run of the same product.`} /></div>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const mine = r.createdBy === meta.me.id && Date.now() - Date.parse(r.createdAt) < meta.settings.editHours * 3600e3;
            return (
              <li key={r.id} className={`${card} p-4 ${focus === r.id ? "ring-2 ring-indigo-400" : ""}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold tabular-nums">#{r.number}</span><Chip s={r.status} map={RUN_STATUS} />
                  <span className="text-sm mr-auto">{r.product}</span>
                  {meta.settings.qc && r.status === "pending" && <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${r.qc === "pass" ? "bg-green-500/10 text-green-700 dark:text-green-400" : r.qc === "fail" ? "bg-red-500/15 text-red-700 dark:text-red-400" : "bg-amber-500/15 text-amber-700 dark:text-amber-300"}`}>{r.qc === "pass" ? "QC passed" : r.qc === "fail" ? "QC failed" : "Waiting for QC"}</span>}
                  <span className="text-xs font-mono text-muted-foreground">{r.batchNo}</span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">{fmtDate(r.date)}{r.shift ? ` · ${r.shift}` : ""} · {r.by ?? ""}{r.approver ? ` · approved by ${r.approver}` : ""}</p>
                <dl className="mt-2 grid grid-cols-3 sm:grid-cols-6 gap-2 text-sm">
                  <F l={up(t.filled)} v={r.filled} /><F l={up(t.packs)} v={r.boxes} /><F l="Loose left" v={r.looseLeft} />
                  <F l={`${t.sleeve} waste`} v={`${r.sleeveWaste} · ${r.maths.sleevePct}%`} warn={r.maths.sleevePct > rulesFor(meta, r.locationId).wasteAlertPct} />
                  <F l={`${t.cap} waste`} v={`${r.capWaste} · ${r.maths.capPct}%`} warn={r.maths.capPct > rulesFor(meta, r.locationId).wasteAlertPct} />
                  <F l={`${t.box} waste`} v={`${r.boxWaste} · ${r.maths.boxPct}%`} warn={r.maths.boxPct > rulesFor(meta, r.locationId).wasteAlertPct} />
                </dl>
                {r.extraWaste && <p className="text-xs text-muted-foreground mt-1">Also wasted: {Object.entries(JSON.parse(r.extraWaste) as Record<string, number>).map(([id, q]) => `${q} ${mat(id)}`).join(" · ")}</p>}
                {r.qc === "fail" && r.qcNote && <p className="text-xs text-red-600 mt-1">QC: {r.qcNote}</p>}
                {(r.rejected > 0 || r.test > 0 || r.loosePrev > 0) && <p className="text-xs text-muted-foreground mt-1">{[r.loosePrev && `${r.loosePrev} loose from before`, r.rejected && `${r.rejected} rejected`, r.test && `${r.test} for testing`].filter(Boolean).join(" · ")}</p>}
                {r.notes && <p className="text-xs text-muted-foreground mt-1">{r.notes}</p>}
                <div className="flex flex-wrap gap-2 mt-3">
                  {r.status === "pending" && meta.can.qc && r.qc !== "pass" && <button className={btnGhost} onClick={() => qc(r, "pass")}><ShieldCheck className="w-4 h-4" /> QC pass</button>}
                  {r.status === "pending" && meta.can.qc && r.qc !== "fail" && <button className={`${btnGhost} text-red-600`} onClick={() => setFailing({ id: r.id, note: "" })}><ShieldX className="w-4 h-4" /> QC fail</button>}
                  {r.status === "pending" && meta.can.approve && (!meta.settings.qc || r.qc === "pass") && <button className={btnPrimary} onClick={() => act(r, "approve")}><Check className="w-4 h-4" /> Approve</button>}
                  {r.status === "pending" && (meta.can.approve || mine) && <button className={btnGhost} onClick={() => setForm(r)}>Edit</button>}
                  {r.status === "pending" && (meta.can.approve || mine) && <button className={`${btnGhost} text-red-600`} onClick={() => act(r, "discard")}>Discard</button>}
                  {r.status === "approved" && meta.can.approve && <button className={btnGhost} onClick={() => setForm(r)}>Edit</button>}
                  {r.status === "approved" && meta.can.approve && <button className={btnGhost} onClick={() => act(r, "reverse")}><Undo2 className="w-4 h-4" /> Reverse</button>}
                </div>
                <EditHistory meta={meta} type="run" id={r.id} count={edits[r.id]} />
                {failing?.id === r.id && <form className="flex flex-wrap gap-2 mt-2" onSubmit={(e) => { e.preventDefault(); void qc(r, "fail", failing.note.trim()); }}>
                  <input autoFocus aria-label="Why it failed" className={`${field} flex-1 min-w-48`} placeholder="Why did it fail? (TDS, leak, seal, label…)" value={failing.note} onChange={(e) => setFailing({ ...failing, note: e.target.value })} />
                  <button className={`${btnPrimary} !bg-red-600`} disabled={!failing.note.trim()}>Mark failed</button><button type="button" className={btnGhost} onClick={() => setFailing(null)}>Cancel</button></form>}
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
  const t = termsOf(meta);
  const [plant, setPlant] = usePlant(meta);
  const [xw, setXw] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(initial?.extraWaste ? (JSON.parse(initial.extraWaste) as Record<string, number>) : {}).map(([k, v]) => [k, String(v)])));
  const [orders, setOrders] = useState<OrderLite[]>([]);
  const [f, setF] = useState({ date: initial?.date ?? today(), shift: initial?.shift ?? "", orderId: initial?.orderId ?? "", productId: initial?.productId ?? "", filled: s(initial?.filled), rejected: s(initial?.rejected), test: s(initial?.test),
    boxes: s(initial?.boxes), sleeveWaste: s(initial?.sleeveWaste), capWaste: s(initial?.capWaste), boxWaste: s(initial?.boxWaste), notes: initial?.notes ?? "" });
  const simple = meta.settings.simple;
  const [pick, setPick] = useState<Pick>(() => (initial ? pickOf(meta, initial.productId) : emptyPick));
  const [loosePrevGot, setLoosePrev] = useState(initial?.loosePrev ?? 0);
  const [boxesTouched, setBoxesTouched] = useState(!!initial);
  const [approve, setApprove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { if (initial) setPlant(initial.locationId); }, [initial]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void api<{ orders: OrderLite[] }>("/api/bottling/orders?status=open").then((r) => r.ok && setOrders(r.data.orders.filter((o) => o.status !== "draft"))); }, []);
  const picked = simple && !f.orderId ? productOf(meta, pick, plant) : undefined;
  const productId = f.orderId ? orders.find((o) => o.id === f.orderId)?.productId ?? f.productId : simple ? picked?.id ?? "" : f.productId;
  const product = meta.products.find((p) => p.id === productId);
  useEffect(() => { if (!initial && productId && plant) void api<{ loosePrev: number }>(`/api/bottling/runs?prefill=1&productId=${productId}&locationId=${plant}`).then((r) => r.ok && setLoosePrev(r.data.loosePrev)); }, [productId, plant, initial]);
  const loosePrev = simple && !productId ? 0 : loosePrevGot;
  const n = (v: string) => Number(v || 0);
  const per = product?.perBox ?? (simple ? rulesFor(meta, plant).perBox : 1);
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
    const viaPick = simple && !f.orderId && !product;
    if (viaPick && !pickDone(pick)) { setErr(`Choose the brand, size and ${t.capType.toLowerCase()}`); return; }
    if (!product && !viaPick) { setErr("Choose the order, or the product for stock production"); return; }
    if (!n(f.filled)) { setErr(`Enter the ${t.units} ${t.filled}`); return; }
    if (boxes > maxBoxes) { setErr(`${good} good ${t.units} make at most ${maxBoxes} ${t.packs}`); return; }
    setBusy(true);
    const body = { ...f, productId, ...(viaPick ? pickBody(pick) : {}), boxes: String(boxes), locationId: plant, approve: approve && !meta.settings.qc,
      extraWaste: simple || !product ? {} : Object.fromEntries(Object.entries(xw).filter(([id, v]) => v && product.extras.some((x) => x.itemId === id))) };
    const r = await api<{ run: Run; error?: string }>(initial ? `/api/bottling/runs/${initial.id}` : "/api/bottling/runs", { method: initial ? "PATCH" : "POST", body: JSON.stringify(initial ? { action: "edit", ...body } : body) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't save"); return; }
    onDone(r.data.error ? `Saved as #${r.data.run.number}, but not approved: ${r.data.error}` : initial ? "Saved" : `Saved as #${r.data.run.number} · batch ${r.data.run.batchNo}${r.data.run.status === "approved" ? " · approved" : " · sent for approval"}`);
  }
  const warn = (p: number) => (p > rulesFor(meta, plant).wasteAlertPct ? "text-red-600 font-medium" : "text-muted-foreground");
  return (
    <section data-phone-nofab className={`${card} p-4 md:p-5 space-y-4`}>
      <h2 className="font-semibold">{initial ? `Edit run #${initial.number}` : "Production entry"}</h2>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {meta.plants.length > 1 && <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Plant</span><PlantSelect meta={meta} value={plant} onChange={setPlant} /></label>}
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Date</span><input type="date" className={`${field} h-11`} value={f.date} max={today()} onChange={(e) => set("date")(e.target.value)} /></label>
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Shift</span>
          <SelectField className={`${field} h-11`} value={f.shift} onChange={(e) => set("shift")(e.target.value)}><option value="">–</option><option>Day</option><option>Night</option><option>General</option></SelectField></label>
        <label className="block text-sm col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Order</span>
          <SelectField className={`${field} h-11`} value={f.orderId} onChange={(e) => set("orderId")(e.target.value)}><option value="">Stock production (no order)</option>{plantOrders.map((o) => <option key={o.id} value={o.id}>{o.ref} · {o.party} · {meta.products.find((p) => p.id === o.productId)?.name}</option>)}</SelectField></label>
        {!f.orderId && simple && <PickFields meta={meta} plant={plant} value={pick} onChange={setPick} />}
        {!f.orderId && !simple && <label className="block text-sm col-span-2"><span className="block text-xs font-medium text-muted-foreground mb-1">Product</span>
          <SelectField className={`${field} h-11`} value={f.productId} onChange={(e) => set("productId")(e.target.value)}><option value="">Choose…</option>{meta.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</SelectField></label>}
      </div>
      {product && !simple && <p className="text-xs text-muted-foreground">{product.perBox} {t.units} per {t.pack} · uses {[product.sleeveItemId, product.capItemId, product.boxItemId, ...product.extras.map((x) => x.itemId)].map((id) => id && meta.materials.find((m) => m.itemId === id)?.name).filter(Boolean).join(", ")}</p>}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <NumField label={`${up(t.units)} ${t.filled}`} value={f.filled} onChange={set("filled")} />
        <NumField label="Loose from last run" value={String(loosePrev)} onChange={() => {}} auto disabled hint="Carried forward automatically" />
        {!simple && <NumField label={`Rejected ${t.units}`} value={f.rejected} onChange={set("rejected")} />}
        <NumField label={`${up(t.units)} for testing`} value={f.test} onChange={set("test")} />
        <NumField label={`${up(t.packs)} packed`} value={boxesTouched ? f.boxes : String(maxBoxes)} onChange={(v) => { setBoxesTouched(true); set("boxes")(v); }} hint={`Up to ${maxBoxes} from ${good} good ${t.units}`} />
        {(!product || product.sleeveItemId) && <NumField label={`${t.sleeve} wastage`} value={f.sleeveWaste} onChange={set("sleeveWaste")} hint={<span className={warn(sp)}>{sp}%</span>} />}
        {(!product || product.capItemId) && <NumField label={`${t.cap} wastage`} value={f.capWaste} onChange={set("capWaste")} hint={<span className={warn(cp)}>{cp}%</span>} />}
        <NumField label={`${t.box} wastage`} value={f.boxWaste} onChange={set("boxWaste")} hint={<span className={warn(bp)}>{bp}%</span>} />
        {!simple && product?.extras.map((x) => { const m = meta.materials.find((y) => y.itemId === x.itemId); const used = x.qty * (x.per === "pack" ? boxes : n(f.filled)); const w = Number(xw[x.itemId] || 0); const p2 = pct(w, used); return (
          <label key={x.itemId} className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">{m?.name ?? "Material"} wastage{m?.unit ? ` (${m.unit})` : ""}</span>
            <input inputMode="decimal" aria-label={`${m?.name ?? "Material"} wastage`} className="w-full h-11 rounded-lg border bg-background px-3 text-base tabular-nums" value={xw[x.itemId] ?? ""} onChange={(e) => setXw({ ...xw, [x.itemId]: e.target.value.replace(/[^\d.]/g, "") })} />
            <span className="block text-[11px] text-muted-foreground mt-0.5">uses {Math.round(used * 1000) / 1000} · <span className={warn(p2)}>{p2}%</span></span></label>); })}
      </div>
      <div className={`rounded-xl px-4 py-3 text-sm flex flex-wrap gap-x-6 gap-y-1 ${loose < 0 || loose >= per ? "bg-red-500/10" : "bg-muted/50"}`}>
        <span>Good {t.units} <b className="tabular-nums">{good}</b></span><span>{up(t.packs)} <b className="tabular-nums">{boxes}</b></span>
        <span>Loose left <b className={`tabular-nums ${loose < 0 ? "text-red-600" : ""}`}>{loose}</b>{loose >= per ? ` (that's ${Math.floor(loose / per)} more ${Math.floor(loose / per) === 1 ? t.pack : t.packs})` : ""}</span>
      </div>
      <input className={field} placeholder="Notes (optional): stoppages, remarks…" value={f.notes} maxLength={500} onChange={(e) => set("notes")(e.target.value)} />
      {initial?.status === "approved" && <p className="text-xs text-amber-700 dark:text-amber-300">This entry is approved: saving corrects the stock by the difference only. The change is recorded.</p>}
      {meta.settings.qc && !initial && <p className="text-xs text-muted-foreground">Quality control checks the batch first; then the Plant Head approves it.</p>}
      {!initial && meta.can.approve && !meta.settings.qc && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={approve} onChange={(e) => setApprove(e.target.checked)} /> Approve it now (you&apos;re the Plant Head)</label>}
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <div className="flex gap-2"><button className={btnPrimary} disabled={busy} onClick={save}>{busy ? "Saving…" : initial ? "Save" : approve && !meta.settings.qc ? "Save and approve" : meta.settings.qc ? "Save for QC" : "Save for approval"}</button><button className={btnGhost} onClick={onCancel}>Cancel</button></div>
    </section>
  );
}
const s = (n?: number) => (n === undefined || n === null ? "" : String(n));
