"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import { SelectField } from "@/components/ui/select-field";
import { BADGE, Chip, Page, PageHead, PlantSelect, api, btnGhost, card, downloadCsv, fmtDate, qtyText, today, usePlantMeta, termsOf, up, plural, type Terms } from "./shared";

type Mat = { itemId: string; name: string; plantId: string; plant: string; balance: number; reserved: number; free: number; cover: number | null; badge: string; reorder: number; clientSupplied: boolean };
type Data = {
  plants: { id: string; name: string }[]; terms: Terms;
  blocks: Record<"sleeve" | "cap" | "box" | "other", Mat[]>;
  fg: { productId: string; itemId: string; name: string; plant: string; boxes: number; loose: number; bottles: number; perBox: number }[];
  batches: { productId: string; name: string; plant: string; batchNo: string; made: string | null; run: number | null; boxes: number; bottles: number }[];
  loose: { productId: string; name: string; plant: string; loose: number; perBox: number; lastRun: number | null; lastDate: string | null }[];
  moves: { id: string; date: string; plant: string; itemId: string; item: string; source: string; note: string | null; batchNo: string | null; qty: number; balance: number; by: string | null; reversed: boolean }[];
  items: { id: string; name: string }[];
};
type Tab = "materials" | "fg" | "loose" | "moves";

/** Plant stock: what's on the shelf now (raw material, finished goods by batch, loose bottles) and every movement */
export function PlantStock() {
  const { meta } = usePlantMeta();
  const sp = useSearchParams(), router = useRouter();
  const tab = (["materials", "fg", "loose", "moves"].includes(sp.get("tab") ?? "") ? sp.get("tab") : "materials") as Tab;
  const [plant, setPlant] = useState("");
  const [item, setItem] = useState(sp.get("item") ?? "");
  const [from, setFrom] = useState(today().slice(0, 8) + "01");
  const [to, setTo] = useState(today());
  const [d, setD] = useState<Data | null>(null);
  useEffect(() => { void api<Data>(`/api/bottling/stock?plant=${plant}&from=${from}&to=${to}&item=${item}`).then((r) => r.ok && setD(r.data)); }, [plant, from, to, item]);
  if (!meta) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  const T = termsOf(meta);
  const go = (t: Tab, it?: string) => { if (it !== undefined) setItem(it); router.replace(`/inventory/plant/stock?tab=${t}${it ? `&item=${it}` : ""}`); };
  const multi = (d?.plants.length ?? 1) > 1;
  const sel = "rounded-lg border bg-background px-2.5 py-2 text-sm";
  const TABS: [Tab, string][] = [["materials", "Raw material"], ["fg", "Finished goods"], ["loose", `Loose ${T.units}`], ["moves", "Stock movements"]];
  const th = "px-3 py-2 font-medium whitespace-nowrap", num = "px-3 py-1.5 text-right tabular-nums whitespace-nowrap", td = "px-3 py-1.5 whitespace-nowrap";
  const mats = d ? (["sleeve", "cap", "box", "other"] as const).flatMap((k) => d.blocks[k].map((x) => ({ ...x, kind: k }))) : [];
  const kindName = { sleeve: plural(T.sleeve), cap: plural(T.cap), box: plural(T.box), other: "Other materials" };
  const csv = () => {
    if (!d) return;
    if (tab === "materials") downloadCsv(`raw-material-${today()}.csv`, [["Type", "Material", "Plant", "Balance", "Reserved for orders", "Free", "Reorder level", "Days of cover", "Status"], ...mats.map((x) => [kindName[x.kind], x.name, x.plant, x.balance, x.reserved, x.free, x.reorder, x.cover ?? "", BADGE[x.badge]?.label ?? x.badge])]);
    if (tab === "fg") downloadCsv(`finished-goods-${today()}.csv`, [["Product", "Plant", "Batch", "Made on", "Run", up(T.packs), up(T.units)], ...d.batches.map((b) => [b.name, b.plant, b.batchNo, b.made ?? "", b.run ?? "", b.boxes, b.bottles])]);
    if (tab === "loose") downloadCsv(`loose-${today()}.csv`, [["Product", "Plant", `Loose ${T.units}`, "Last run", "Date"], ...d.loose.map((x) => [x.name, x.plant, x.loose, x.lastRun ?? "", x.lastDate ?? ""])]);
    if (tab === "moves") downloadCsv(`stock-movements-${from}-${to}.csv`, [["Date", "Plant", "Item", "From", "Batch", "In", "Out", "Balance", "Details", "By"], ...d.moves.map((m) => [m.date, m.plant, m.item, m.source, m.batchNo ?? "", m.qty > 0 ? m.qty : "", m.qty < 0 ? -m.qty : "", m.balance, m.note ?? "", m.by ?? ""])]);
  };
  return (
    <Page wide>
      <PageHead title="Plant stock" sub={`Sleeves, caps and ${plural(T.box).toLowerCase()} on hand, finished ${T.packs} by batch, and every movement.`}>
        <button className={btnGhost} disabled={!d} onClick={csv}><Download className="w-4 h-4" /> CSV</button>
      </PageHead>
      <div className="flex flex-wrap gap-1.5">{TABS.map(([id, label]) => <button key={id} onClick={() => go(id)} className={`h-8 px-3 rounded-full border text-sm ${tab === id ? "bg-indigo-600 border-indigo-600 text-white font-medium" : "bg-card hover:bg-muted"}`}>{label}</button>)}</div>
      <div className="flex flex-wrap items-center gap-2">
        <PlantSelect meta={meta} value={plant} onChange={setPlant} all />
        {tab === "moves" && <>
          <SelectField aria-label="Item" className={`${sel} max-w-xs`} value={item} onChange={(e) => go("moves", e.target.value)}><option value="">All items</option>{d?.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</SelectField>
          <input aria-label="From" type="date" className={sel} value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
          <span className="text-sm text-muted-foreground">to</span>
          <input aria-label="To" type="date" className={sel} value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </>}
      </div>
      {!d ? <div className="skeleton h-96 rounded-2xl" /> : tab === "materials" ? (
        mats.length === 0 ? <p className="text-sm text-muted-foreground">No materials yet. They appear after the first goods inward.</p> : (["sleeve", "cap", "box", "other"] as const).filter((k) => d.blocks[k].length).map((k) => (
          <section key={k} className={`${card} overflow-x-auto`}>
            <h2 className="font-semibold px-4 pt-4">{kindName[k]}</h2>
            <table className="w-full text-sm min-w-[640px] mt-2">
              <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className={th}>Material</th>{multi && <th className={th}>Plant</th>}<th className={`${th} text-right`}>Balance</th><th className={`${th} text-right`}>Reserved for orders</th><th className={`${th} text-right`}>Free</th><th className={`${th} text-right`}>Reorder level</th><th className={`${th} text-right`}>Days of cover</th><th className={th}>Status</th></tr></thead>
              <tbody className="divide-y">{d.blocks[k].map((x) => (
                <tr key={x.plantId + x.itemId}>
                  <td className={td}><button className="hover:underline text-left" title="See movements" onClick={() => go("moves", x.itemId)}>{x.name}</button>{x.clientSupplied && <span className="ml-1 text-[10px] text-muted-foreground">client&apos;s</span>}</td>
                  {multi && <td className={`${td} text-muted-foreground`}>{x.plant}</td>}
                  <td className={`${num} ${x.balance < 0 ? "text-red-600 font-semibold" : ""}`}>{qtyText(x.balance)}</td>
                  <td className={`${num} text-muted-foreground`}>{x.reserved ? qtyText(x.reserved) : "–"}</td>
                  <td className={`${num} font-medium ${x.free < 0 ? "text-orange-600" : ""}`}>{qtyText(x.free)}</td>
                  <td className={`${num} text-muted-foreground`}>{x.reorder ? qtyText(x.reorder) : "–"}</td>
                  <td className={`${num} text-muted-foreground`}>{x.cover ?? "–"}</td>
                  <td className={td}><Chip s={x.badge} map={BADGE} /></td>
                </tr>))}</tbody>
            </table>
          </section>))
      ) : tab === "fg" ? (
        d.fg.length === 0 ? <p className="text-sm text-muted-foreground">No finished {T.packs} in stock. Stock comes in when a production entry is approved.</p> : (
          <section className={`${card} overflow-x-auto`}>
            <table className="w-full text-sm min-w-[640px]">
              <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className={th}>Product / batch</th>{multi && <th className={th}>Plant</th>}<th className={th}>Made on</th><th className={`${th} text-right`}>{up(T.packs)}</th><th className={`${th} text-right`}>{up(T.units)}</th></tr></thead>
              <tbody>{d.fg.filter((x) => x.boxes).map((x) => (<FgRows key={x.productId + x.plant} x={x} multi={multi} batches={d.batches.filter((b) => b.productId === x.productId && b.plant === x.plant)} go={() => go("moves", x.itemId)} T={T} />))}</tbody>
              <tfoot><tr className="border-t font-semibold"><td className={td} colSpan={multi ? 3 : 2}>Total</td><td className={num}>{qtyText(d.fg.reduce((s, x) => s + x.boxes, 0))}</td><td className={num}>{qtyText(d.fg.reduce((s, x) => s + x.boxes * x.perBox, 0))}</td></tr></tfoot>
            </table>
            <p className="px-3 py-2 text-xs text-muted-foreground">Dispatch takes the oldest batch first. Loose {T.units} are on the next tab.</p>
          </section>)
      ) : tab === "loose" ? (
        d.loose.length === 0 ? <p className="text-sm text-muted-foreground">No loose {T.units}.</p> : (
          <section className={`${card} overflow-x-auto`}>
            <table className="w-full text-sm min-w-[560px]">
              <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className={th}>Product</th>{multi && <th className={th}>Plant</th>}<th className={`${th} text-right`}>Loose {T.units}</th><th className={th}>From run</th></tr></thead>
              <tbody className="divide-y">{d.loose.map((x) => <tr key={x.productId + x.plant}><td className={td}>{x.name}</td>{multi && <td className={`${td} text-muted-foreground`}>{x.plant}</td>}<td className={num}>{x.loose}</td><td className={`${td} text-muted-foreground`}>{x.lastRun ? `#${x.lastRun} · ${fmtDate(x.lastDate!)}` : "–"}</td></tr>)}</tbody>
            </table>
            <p className="px-3 py-2 text-xs text-muted-foreground">Loose {T.units} carry into the next production entry of the same product and get packed there. They can&apos;t be dispatched until they make a full {T.pack}.</p>
          </section>)
      ) : (
        d.moves.length === 0 ? <p className="text-sm text-muted-foreground">No stock movements in this period.</p> : (
          <section className={`${card} overflow-x-auto`}>
            <table className="w-full text-sm min-w-[860px]">
              <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className={th}>Date</th>{multi && <th className={th}>Plant</th>}<th className={th}>Item</th><th className={th}>From</th><th className={`${th} text-right`}>In</th><th className={`${th} text-right`}>Out</th><th className={`${th} text-right`}>Balance</th><th className={th}>Details</th></tr></thead>
              <tbody className="divide-y">{d.moves.map((m) => (
                <tr key={m.id} className={m.reversed ? "text-muted-foreground line-through" : ""}>
                  <td className={td}>{fmtDate(m.date)}</td>{multi && <td className={td}>{m.plant}</td>}<td className={td}>{m.item}</td><td className={td}>{m.source}</td>
                  <td className={`${num} text-emerald-700 dark:text-emerald-400`}>{m.qty > 0 ? qtyText(m.qty) : ""}</td><td className={`${num} text-red-600`}>{m.qty < 0 ? qtyText(-m.qty) : ""}</td><td className={num}>{qtyText(m.balance)}</td>
                  <td className="px-3 py-1.5 text-xs text-muted-foreground max-w-[22rem] truncate" title={m.note ?? ""}>{m.batchNo ? `${m.batchNo} · ` : ""}{m.note}{m.by ? ` · ${m.by}` : ""}</td>
                </tr>))}</tbody>
            </table>
          </section>)
      )}
    </Page>
  );
}

function FgRows({ x, batches, multi, go, T }: { x: Data["fg"][number]; batches: Data["batches"]; multi: boolean; go: () => void; T: Terms }) {
  return <>
    <tr className="border-t bg-muted/30 font-medium"><td className="px-3 py-1.5"><button className="hover:underline text-left" title="See movements" onClick={go}>{x.name}</button></td>{multi && <td className="px-3 py-1.5">{x.plant}</td>}<td /><td className="px-3 py-1.5 text-right tabular-nums">{qtyText(x.boxes)}</td><td className="px-3 py-1.5 text-right tabular-nums">{qtyText(x.boxes * x.perBox)}</td></tr>
    {batches.map((b) => <tr key={b.batchNo} className="text-muted-foreground"><td className="px-3 py-1 pl-7 font-mono text-xs">{b.batchNo}{b.run ? <span className="font-sans"> · run #{b.run}</span> : null}</td>{multi && <td />}<td className="px-3 py-1 text-xs">{b.made ? fmtDate(b.made) : "–"}</td><td className="px-3 py-1 text-right tabular-nums">{qtyText(b.boxes)}</td><td className="px-3 py-1 text-right tabular-nums">{qtyText(b.bottles)} <span className="sr-only">{T.units}</span></td></tr>)}
  </>;
}
