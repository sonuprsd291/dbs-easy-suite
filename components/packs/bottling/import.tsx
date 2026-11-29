"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowLeft, Copy, Download, FileSpreadsheet, Trash2, Upload } from "lucide-react";
import { NoAccess, Page, PageHead, Toast, btnGhost, btnPrimary, card, downloadCsv, field, plural, termsOf, today, usePlantMeta } from "./shared";
import { SelectField } from "@/components/ui/select-field";

type ImpType = "sleeve" | "cap" | "box" | "fg";
type Row = { type: ImpType; plant: string; brand: string | null; sizeMl: number | null; capType: string | null; perBox: number | null; qty: number; note: string | null; on: boolean };
type Preview = { layout: "old" | "template"; plants: string[]; rows: Omit<Row, "on">[]; suppliers: { name: string; exists: boolean }[]; importedAt: string | null; warnings: string[] };

const TEMPLATE = [["Plant", "Type", "Brand", "Size ml", "Cap type", "Bottles per box", "Quantity"], ["Main plant", "Sleeve", "Brand A", 330, "", "", 5000], ["Main plant", "Cap", "", "", "Standard", "", 20000],
  ["Main plant", "Box", "Brand A", "", "", 24, 400], ["Main plant", "Finished goods", "Brand A", 330, "Standard", 24, 120]];

/** Opening balances from Excel: the old tracking workbook or the import template */
export function PlantImport() {
  const { meta, refresh } = usePlantMeta();
  const inp = useRef<HTMLInputElement>(null);
  const [p, setP] = useState<Preview | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [plantMap, setPlantMap] = useState<Record<string, string>>({});
  const [sup, setSup] = useState<Record<string, boolean>>({});
  const [date, setDate] = useState(today());
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [done, setDone] = useState<{ made: number; lines: number; suppliers: number } | null>(null);
  if (!meta) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  if (!meta.can.setup) return <NoAccess text="Only the owner and the Plant Head import opening balances." />;
  const plants = meta.allPlants ?? meta.plants;
  const T = termsOf(meta);
  const TYPE_LABEL: Record<ImpType, string> = { sleeve: plural(T.sleeve), cap: plural(T.cap), box: plural(T.box), fg: `Finished goods (${T.packs})` };

  async function upload(f: File) {
    setBusy(true); setP(null); setDone(null);
    const fd = new FormData(); fd.append("file", f);
    const r = await fetch("/api/bottling/import", { method: "POST", body: fd });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: d.error ?? "Couldn't read the file" }); return; }
    const pv = d as Preview;
    setP(pv);
    setRows(pv.rows.map((x) => ({ ...x, on: x.qty > 0 })));
    setPlantMap(Object.fromEntries(pv.plants.map((n) => [n, plants.find((x) => x.name.toLowerCase() === n.toLowerCase())?.id ?? (plants.length === 1 ? plants[0].id : "")])));
    setSup(Object.fromEntries(pv.suppliers.filter((s) => !s.exists).map((s) => [s.name, true])));
  }
  const upd = (i: number, v: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...v } : r)));
  const chosen = rows.filter((r) => r.on);
  const problem = (r: Row) => (!plantMap[r.plant] ? "Choose the plant" : (r.type === "sleeve" || r.type === "fg") && !r.sizeMl ? "Choose the size" : r.type === "cap" && !r.capType ? "Cap type?" : r.type !== "cap" && !r.brand ? "Brand?" : r.type === "fg" && !Number.isInteger(r.qty) ? "Whole boxes" : null);
  const bad = chosen.filter(problem).length;

  async function commit() {
    setBusy(true);
    const r = await fetch("/api/bottling/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date, suppliers: Object.entries(sup).filter(([, v]) => v).map(([k]) => k),
      rows: chosen.map((x) => ({ type: x.type, plantId: plantMap[x.plant], brand: x.brand, sizeMl: x.sizeMl, capType: x.capType, perBox: x.perBox, qty: x.qty })) }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: d.error ?? "Couldn't import" }); return; }
    setDone(d); setP(null); void refresh();
  }

  return (
    <Page wide>
      <Link href="/inventory/plant/setup" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Plant setup</Link>
      <PageHead title="Import from Excel" sub={`Bring in today's balances: ${plural(T.sleeve).toLowerCase()}, ${plural(T.cap).toLowerCase()}, ${plural(T.box).toLowerCase()} and finished goods. Brands, materials, pack formats and products that don't exist yet are made for you.`}>
        <button className={btnGhost} onClick={() => downloadCsv("plant-opening-balances-template.csv", TEMPLATE)}><Download className="w-4 h-4" /> Template</button>
      </PageHead>

      {done && <section className={`${card} p-4 text-sm space-y-2`}><p className="font-semibold text-green-700 dark:text-green-400">Imported</p>
        <p>{done.lines} opening balances booked, {done.made} new materials / products made{done.suppliers ? `, ${done.suppliers} suppliers added` : ""}.</p>
        <div className="flex flex-wrap gap-2"><Link className={btnPrimary} href="/inventory/plant">See the plant dashboard</Link><Link className={btnGhost} href="/inventory/plant/setup">Check setup (pack formats, products)</Link></div></section>}

      {!p && (
        <section className={`${card} p-6 text-center space-y-3`}>
          <FileSpreadsheet className="w-10 h-10 mx-auto text-muted-foreground" />
          <p className="text-sm text-muted-foreground max-w-lg mx-auto">Upload your old tracking workbook (.xlsx) and the balances on its live material sheet are read for you, or fill in the template. Nothing is saved until you check it and press Import.</p>
          <button className={btnPrimary} disabled={busy} onClick={() => inp.current?.click()}><Upload className="w-4 h-4" /> {busy ? "Reading…" : "Choose file"}</button>
          <input ref={inp} type="file" hidden accept=".xlsx,.csv" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
        </section>
      )}

      {p && (<>
        <section className={`${card} p-4 space-y-3`}>
          <p className="text-sm">{p.layout === "old" ? "Read from the old tracking workbook." : "Read from the template."} <b>{rows.length}</b> balances found. Check sizes and quantities, untick anything you don&apos;t want.</p>
          {p.warnings.map((w, i) => <p key={i} className="text-sm text-amber-700 dark:text-amber-300">{w}</p>)}
          <div className="flex flex-wrap gap-3 items-end">
            <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Balances as on</span><input type="date" className={field} value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></label>
            {p.plants.map((n) => <label key={n} className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">“{n}” is</span>
              <SelectField className={field} value={plantMap[n] ?? ""} onChange={(e) => setPlantMap({ ...plantMap, [n]: e.target.value })}><option value="">Choose plant…</option>{plants.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</SelectField></label>)}
          </div>
          {p.suppliers.length > 0 && <div className="text-sm"><p className="text-xs font-medium text-muted-foreground mb-1">Suppliers (one spelling each)</p><div className="flex flex-wrap gap-3">{p.suppliers.map((s) => s.exists ? <span key={s.name} className="text-muted-foreground">{s.name} ✓ already there</span> : <label key={s.name} className="flex items-center gap-1.5"><input type="checkbox" checked={!!sup[s.name]} onChange={(e) => setSup({ ...sup, [s.name]: e.target.checked })} /> Add {s.name}</label>)}</div></div>}
          {p.importedAt && <label className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-300"><input type="checkbox" className="mt-0.5" checked={again} onChange={(e) => setAgain(e.target.checked)} /> Balances were already imported (as on {p.importedAt}). Importing again adds this stock on top. Tick to go ahead anyway.</label>}
        </section>

        {(["sleeve", "cap", "box", "fg"] as ImpType[]).map((t) => {
          const idx = rows.map((r, i) => [r, i] as const).filter(([r]) => r.type === t);
          if (!idx.length) return null;
          return (
            <section key={t} className={`${card} overflow-x-auto`}>
              <h2 className="font-semibold px-4 pt-3">{TYPE_LABEL[t]}</h2>
              <table className="w-full text-sm min-w-[720px] mt-2">
                <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className="px-3 py-2 w-8" /><th className="px-2 py-2 font-medium">{t === "cap" ? "Cap type" : "Brand"}</th>{t !== "cap" && t !== "box" && <th className="px-2 py-2 font-medium">Size</th>}{(t === "box" || t === "fg") && <th className="px-2 py-2 font-medium">Per box</th>}{t === "fg" && <th className="px-2 py-2 font-medium">Cap</th>}<th className="px-2 py-2 font-medium text-right">Quantity</th><th className="px-2 py-2 font-medium">Note</th><th className="px-2 py-2" /></tr></thead>
                <tbody className="divide-y">{idx.map(([r, i]) => { const pr = r.on ? problem(r) : null; return (
                  <tr key={i} className={r.on ? "" : "opacity-50"}>
                    <td className="px-3 py-1.5"><input type="checkbox" aria-label="Include" checked={r.on} onChange={(e) => upd(i, { on: e.target.checked })} /></td>
                    <td className="px-2 py-1.5">{t === "cap" ? <input className={`${field} !py-1 !w-36`} value={r.capType ?? ""} onChange={(e) => upd(i, { capType: e.target.value || null })} /> : <input className={`${field} !py-1 !w-40`} value={r.brand ?? ""} onChange={(e) => upd(i, { brand: e.target.value || null })} />}</td>
                    {t !== "cap" && t !== "box" && <td className="px-2 py-1.5"><SelectField className={`${field} !py-1 !w-24 ${!r.sizeMl && r.on ? "border-red-500" : ""}`} value={r.sizeMl ?? ""} onChange={(e) => upd(i, { sizeMl: Number(e.target.value) || null })}><option value="">Size…</option>{[...new Set([...meta.settings.sizes, ...(r.sizeMl ? [r.sizeMl] : [])])].sort((a, b) => a - b).map((s) => <option key={s} value={s}>{s} {T.sizeUnit}</option>)}</SelectField></td>}
                    {(t === "box" || t === "fg") && <td className="px-2 py-1.5"><input inputMode="numeric" aria-label="Bottles per box" className={`${field} !py-1 !w-16`} value={r.perBox ?? ""} onChange={(e) => upd(i, { perBox: Number(e.target.value.replace(/\D/g, "")) || null })} /></td>}
                    {t === "fg" && <td className="px-2 py-1.5"><SelectField className={`${field} !py-1 !w-32`} value={r.capType ?? ""} onChange={(e) => upd(i, { capType: e.target.value || null })}><option value="">None</option>{[...new Set([...meta.settings.capTypes, ...(r.capType ? [r.capType] : [])])].map((c) => <option key={c}>{c}</option>)}</SelectField></td>}
                    <td className="px-2 py-1.5 text-right"><input inputMode="decimal" aria-label="Quantity" className={`${field} !py-1 !w-28 text-right tabular-nums`} value={String(r.qty)} onChange={(e) => upd(i, { qty: Number(e.target.value.replace(/[^\d.]/g, "")) || 0 })} /></td>
                    <td className="px-2 py-1.5 text-xs">{pr ? <span className="text-red-600">{pr}</span> : r.note ? <span className="text-amber-700 dark:text-amber-300">{r.note}</span> : null}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{(t === "sleeve" || t === "fg") && <button aria-label="Split into another size" title="Split into another size" className="p-1 text-muted-foreground hover:text-foreground" onClick={() => setRows([...rows.slice(0, i + 1), { ...r, sizeMl: null, qty: 0, note: null }, ...rows.slice(i + 1)])}><Copy className="w-4 h-4" /></button>}
                      <button aria-label="Remove row" className="p-1 text-muted-foreground hover:text-red-600" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 className="w-4 h-4" /></button></td>
                  </tr>); })}</tbody>
              </table>
            </section>
          );
        })}

        <div className="flex flex-wrap items-center gap-3">
          <button className={btnPrimary} disabled={busy || !chosen.length || bad > 0 || (!!p.importedAt && !again)} onClick={commit}>{busy ? "Importing…" : `Import ${chosen.length} balances`}</button>
          <button className={btnGhost} onClick={() => setP(null)}>Choose another file</button>
          {bad > 0 && <span className="text-sm text-red-600">{bad} row{bad > 1 ? "s" : ""} need{bad > 1 ? "" : "s"} a fix (in red)</span>}
        </div>
      </>)}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}
