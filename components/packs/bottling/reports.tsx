"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Page, PageHead, PlantSelect, api, btnGhost, btnPrimary, card, downloadCsv, field, fmtDate, qtyText, today, usePlantMeta, termsOf, up, plural } from "./shared";

type Tab = "production" | "wastage" | "reconciliation" | "client" | "orders" | "dispatch" | "grn" | "trace";
const TABS: [Tab, string][] = [["production", "Daily production"], ["wastage", "Wastage"], ["reconciliation", "Material reconciliation"], ["client", "Client material statement"], ["orders", "Order status"], ["dispatch", "Dispatch register"], ["grn", "GRN register"], ["trace", "Batch traceability"]];
type Data = Record<string, unknown> & { rows?: Record<string, unknown>[] };

export function PlantReports() {
  const { meta } = usePlantMeta();
  const [tab, setTab] = useState<Tab>("production");
  const [plant, setPlant] = useState("");
  const [from, setFrom] = useState(today().slice(0, 8) + "01");
  const [to, setTo] = useState(today());
  const [batch, setBatch] = useState("");
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const run = (b = batch) => { setD(null); setErr(""); void api<Data>(`/api/bottling/reports?type=${tab}&plant=${plant}&from=${from}&to=${to}&batch=${encodeURIComponent(b)}`).then((r) => (r.ok ? setD(r.data) : setErr(r.data.error as string ?? "Couldn't load"))); };
  useEffect(() => { if (tab !== "trace") run(); else setD(null); }, [tab, plant, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!meta) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  const sel = "rounded-lg border bg-background px-2.5 py-2 text-sm";
  const T = termsOf(meta);
  const rows = (d?.rows ?? []) as Record<string, unknown>[];
  const tables: Partial<Record<Tab, { head: string[]; row: (r: Record<string, unknown>) => (string | number | null)[] }>> = {
    production: { head: ["Run", "Date", "Shift", "Product", "Batch", up(T.filled), up(T.packs), "Loose", `${T.sleeve} waste`, `${T.cap} waste`, `${T.box} waste`, `${T.sleeve} %`, `${T.cap} %`, `${T.box} %`],
      row: (r) => { const m = r.maths as Record<string, number>; return [Number(r.number), String(r.date), (r.shift as string) ?? "", String(r.product), String(r.batchNo), Number(r.filled), Number(r.boxes), Number(r.looseLeft), Number(r.sleeveWaste), Number(r.capWaste), Number(r.boxWaste), m.sleevePct, m.capPct, m.boxPct]; } },
    reconciliation: { head: ["Material", "Plant", "Opening", "Received", "Used", "Wasted", "Adjusted", "Closing"], row: (r) => [String(r.name), String(r.plant), Number(r.opening), Number(r.received), Number(r.used), Number(r.wasted), Number(r.adjusted), Number(r.closing)] },
    client: { head: ["Client", "Material", "Plant", "Opening", "Received from client", "Used", "Wasted", "Adjusted / returned", "Balance held"], row: (r) => [String(r.party), String(r.name), String(r.plant), Number(r.opening), Number(r.received), Number(r.used), Number(r.wasted), Number(r.adjusted), Number(r.closing)] },
    orders: { head: ["Order", "Party", "Product", "Status", "Due", up(T.units), up(T.packs), "Packed", "Dispatched", `Pending ${T.units}`], row: (r) => [String(r.ref), String(r.party), String(r.product), String(r.status), (r.requiredDate as string) ?? "", Number(r.bottles), Number(r.orderedBoxes), Number(r.packed), Number(r.dispatched), Number(r.pendingBottles)] },
    dispatch: { head: ["Challan", "Date", "Order", "Party", "Product", up(T.packs), "Replacement", "Vehicle", "Driver", "Invoice", "Status"], row: (r) => [String(r.challan), String(r.date), (r.order as string) ?? "", (r.party as string) ?? "", String(r.product), Number(r.boxes), Number(r.damaged), (r.vehicle as string) ?? "", (r.driver as string) ?? "", (r.invoiceNo as string) ?? "", String(r.status)] },
    grn: { head: ["GRN", "Date", "Supplier", "Invoice", "Lines", "Status"], row: (r) => [String(r.ref), String(r.date), String(r.vendorName), String(r.invoiceNo), (r.lines as { name: string; received: number; rejected: number }[]).map((l) => `${l.name} ${l.received - l.rejected}`).join("; "), String(r.status)] },
  };
  const t = tables[tab];
  const w = d as unknown as { total: Record<string, number>; brands: (Record<string, number> & { brand: string })[] } | null;
  return (
    <Page wide>
      <PageHead title="Plant reports" sub="Every report exports to CSV (opens in Excel)." />
      <div className="flex flex-wrap gap-1.5">{TABS.map(([id, label]) => <button key={id} onClick={() => setTab(id)} className={`h-8 px-3 rounded-full border text-sm ${tab === id ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-muted"}`}>{label}</button>)}</div>
      {tab !== "trace" ? (
        <div className="flex flex-wrap items-center gap-2">
          <PlantSelect meta={meta} value={plant} onChange={setPlant} all />
          <input type="date" aria-label="From" className={sel} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /><span className="text-sm text-muted-foreground">to</span>
          <input type="date" aria-label="To" className={sel} value={to} onChange={(e) => e.target.value && setTo(e.target.value)} />
          {t && <button className={`${btnGhost} ml-auto`} disabled={!rows.length} onClick={() => downloadCsv(`${tab}-${from}-${to}.csv`, [t.head, ...rows.map(t.row)])}><Download className="w-4 h-4" /> CSV</button>}
          {tab === "wastage" && w?.brands && <button className={`${btnGhost} ml-auto`} onClick={() => downloadCsv(`wastage-${from}-${to}.csv`, [["Brand", "Runs", up(T.units), `${T.sleeve} waste`, `${T.sleeve} %`, `${T.cap} waste`, `${T.cap} %`, `${T.box} waste`, `${T.box} %`], ...w.brands.map((b) => [b.brand, b.runs, b.filled, b.sw, b.sleevePct, b.cw, b.capPct, b.bw, b.boxPct])])}><Download className="w-4 h-4" /> CSV</button>}
        </div>
      ) : (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); run(); }}><input className={`${field} !py-2 font-mono`} placeholder={`Batch number on the ${T.pack}`} value={batch} onChange={(e) => setBatch(e.target.value)} /><button className={btnPrimary} disabled={!batch.trim()}>Trace</button></form>
      )}
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      {tab !== "trace" && !d && !err && <div className="skeleton h-64 rounded-2xl" />}
      {t && d && (rows.length === 0 ? <p className="text-sm text-muted-foreground">{tab === "client" ? "No client-supplied material in this period. Tick “Client supplies it” on a material in Plant setup, then receive it from the client in Goods inward." : "Nothing in this period."}</p> : (
        <div className={`${card} overflow-x-auto`}><table className="w-full text-sm min-w-[640px]"><thead><tr className="text-left text-xs text-muted-foreground border-b">{t.head.map((h) => <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">{h}</th>)}</tr></thead>
          <tbody className="divide-y">{rows.map((r, i) => <tr key={i}>{t.row(r).map((c, j) => <td key={j} className={`px-3 py-1.5 whitespace-nowrap ${typeof c === "number" ? "text-right tabular-nums" : ""}`}>{typeof c === "number" ? qtyText(c) : c}</td>)}</tr>)}</tbody></table></div>
      ))}
      {tab === "wastage" && w?.total && (
        <div className={`${card} overflow-x-auto`}>
          <p className="px-4 pt-3 text-sm">All runs: {plural(T.sleeve).toLowerCase()} <b>{w.total.sleevePct}%</b> · {plural(T.cap).toLowerCase()} <b>{w.total.capPct}%</b> · {plural(T.box).toLowerCase()} <b>{w.total.boxPct}%</b> <span className="text-muted-foreground">(weighted: total wasted ÷ total used + wasted)</span></p>
          <table className="w-full text-sm min-w-[560px] mt-2"><thead><tr className="text-left text-xs text-muted-foreground border-b"><th className="px-3 py-2 font-medium">Brand</th><th className="px-3 py-2 font-medium text-right">Runs</th><th className="px-3 py-2 font-medium text-right">{up(T.units)}</th><th className="px-3 py-2 font-medium text-right">{T.sleeve} %</th><th className="px-3 py-2 font-medium text-right">{T.cap} %</th><th className="px-3 py-2 font-medium text-right">{T.box} %</th></tr></thead>
            <tbody className="divide-y">{w.brands.map((b) => <tr key={b.brand}><td className="px-3 py-1.5">{b.brand}</td><td className="px-3 py-1.5 text-right">{b.runs}</td><td className="px-3 py-1.5 text-right tabular-nums">{b.filled.toLocaleString("en-IN")}</td>
              {[b.sleevePct, b.capPct, b.boxPct].map((p, i) => <td key={i} className={`px-3 py-1.5 text-right tabular-nums ${p > meta.settings.wasteAlertPct ? "text-red-600" : ""}`}>{p}%</td>)}</tr>)}</tbody></table>
        </div>
      )}
      {tab === "trace" && d && <Trace d={d as unknown as TraceData} packs={T.packs} units={T.units} />}
    </Page>
  );
}

type TraceData = { run: { number: number; date: string; batchNo: string; product: string; filled: number; boxes: number }; materials: { name: string; qty: number; lot: string | null }[]; lots: { name: string; lot: string; grn: string | null }[]; shipped: { date: string; boxes: number; note: string | null }[] };
function Trace({ d, packs, units }: { d: TraceData; packs: string; units: string }) {
  return (
    <section className={`${card} p-4 space-y-3 text-sm`}>
      <p><b className="font-mono">{d.run.batchNo}</b> · {d.run.product} · made {fmtDate(d.run.date)} on <Link className="text-indigo-600 hover:underline" href="/inventory/plant/production">run #{d.run.number}</Link> · {d.run.filled} {units}, {d.run.boxes} {packs}</p>
      <div><p className="text-xs font-medium text-muted-foreground">Materials that went in</p><ul>{d.materials.map((m, i) => <li key={i}>{m.name}: {qtyText(m.qty)}{m.lot ? <> · lot <span className="font-mono">{m.lot}</span>{d.lots.find((l) => l.lot === m.lot)?.grn ? ` (${d.lots.find((l) => l.lot === m.lot)!.grn})` : ""}</> : ""}</li>)}</ul></div>
      <div><p className="text-xs font-medium text-muted-foreground">Where it went</p>{d.shipped.length ? <ul>{d.shipped.map((s, i) => <li key={i}>{fmtDate(s.date)}: {s.boxes} {packs} · {s.note}</li>)}</ul> : <p className="text-muted-foreground">Still in stock.</p>}</div>
    </section>
  );
}
