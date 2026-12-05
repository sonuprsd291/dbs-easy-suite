"use client";

import { PhoneHero } from "@/components/mobile/ui";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ClipboardList, Factory, PackageCheck, Truck } from "lucide-react";
import { BADGE, Chip, Page, PageHead, PlantSelect, api, btnGhost, btnPrimary, card, fmtDate, qtyText, today, usePlantMeta, termsOf, up, plural } from "./shared";

type Row = { itemId: string; name: string; plantId: string; plant: string; balance: number; reserved: number; free: number; cover: number | null; badge: string; reorder: number; clientSupplied: boolean };
type Dash = {
  plants: { id: string; name: string }[];
  kpi: { filled: number; boxes: number; sleevePct: number; capPct: number; boxPct: number; fgBoxes: number; dispatched: number; replaced: number; openOrders: number; pendingBottles: number };
  blocks: Record<"sleeve" | "cap" | "box" | "other", Row[]>;
  fg: { productId: string; itemId: string; name: string; plant: string; boxes: number; loose: number; bottles: number }[];
  tracker: { id: string; ref: string; party: string; product: string; status: string; requiredDate: string | null; bottles: number; orderedBoxes: number; packed: number; dispatched: number; pendingBottles: number; late: boolean }[];
  pending: number;
};

/** The plant's live dashboard: KPIs, stock per material with badges, finished goods and the order tracker */
export function PlantDashboard() {
  const { meta } = usePlantMeta();
  const [plant, setPlant] = useState("");
  const [from, setFrom] = useState(today().slice(0, 8) + "01");
  const [to, setTo] = useState(today());
  const [d, setD] = useState<Dash | null>(null);
  useEffect(() => { void api<Dash>(`/api/bottling/dashboard?plant=${plant}&from=${from}&to=${to}`).then((r) => r.ok && setD(r.data)); }, [plant, from, to]);
  if (!meta) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  const multi = (d?.plants.length ?? 1) > 1;
  const sel = "rounded-lg border bg-background px-2.5 py-2 text-sm";
  const T = termsOf(meta);
  const pct = (n: number) => <span className={n > meta.settings.wasteAlertPct ? "text-red-600" : ""}>{n}%</span>;
  return (
    <Page wide>
      <PageHead title="Plant" sub="Live stock, production and orders">
        {meta.can.grn && <Link href="/inventory/plant/inward" data-phone-hide className={btnGhost}><PackageCheck className="w-4 h-4" /> Inward</Link>}
        {meta.can.dispatch && <Link href="/inventory/plant/dispatch?new=1" data-phone-hide className={btnGhost}><Truck className="w-4 h-4" /> Dispatch</Link>}
        {meta.can.run && <Link href="/inventory/plant/production?new=1" data-phone-hide className={btnPrimary}><Factory className="w-4 h-4" /> Production entry</Link>}
      </PageHead>
      <div className="flex flex-wrap items-center gap-2">
        <PlantSelect meta={meta} value={plant} onChange={setPlant} all />
        <input aria-label="From" type="date" className={sel} value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        <span className="text-sm text-muted-foreground">to</span>
        <input aria-label="To" type="date" className={sel} value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
        {d && d.pending > 0 && <Link href="/inventory/plant/production?status=pending" className="ml-auto text-sm font-medium text-violet-700 dark:text-violet-300 hover:underline">{d.pending} entr{d.pending === 1 ? "y" : "ies"} waiting for approval</Link>}
      </div>
      {!d ? <div className="skeleton h-96 rounded-2xl" /> : (
        <>
          <PhoneHero label={`${up(T.packs)} packed`} value={d.kpi.boxes.toLocaleString("en-IN")} note={d.pending ? `${d.pending} to approve` : undefined}
            tiles={[{ label: `${up(T.units)} ${T.filled}`, value: d.kpi.filled.toLocaleString("en-IN") }, { label: `${up(T.packs)} dispatched`, value: d.kpi.dispatched.toLocaleString("en-IN"), href: "/inventory/plant/dispatch" }, { label: "Open orders", value: d.kpi.openOrders, href: "/inventory/plant/orders" }]} />
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 max-md:[&>*:nth-child(1)]:hidden max-md:[&>*:nth-child(2)]:hidden max-md:[&>*:nth-child(5)]:hidden max-md:[&>*:nth-child(6)]:hidden">
            <Tile label={`${up(T.units)} ${T.filled}`} value={d.kpi.filled.toLocaleString("en-IN")} />
            <Tile label={`${up(T.packs)} packed`} value={d.kpi.boxes.toLocaleString("en-IN")} />
            <Tile label="Wastage (weighted)" value={<span className="text-base">{T.sleeve[0]} {pct(d.kpi.sleevePct)} · {T.cap[0]} {pct(d.kpi.capPct)} · {T.box[0]} {pct(d.kpi.boxPct)}</span>} />
            <Tile label={`Finished ${T.packs} in stock`} value={d.kpi.fgBoxes.toLocaleString("en-IN")} />
            <Tile label={`${up(T.packs)} dispatched`} value={d.kpi.dispatched.toLocaleString("en-IN")} sub={d.kpi.replaced ? `+${d.kpi.replaced} replacement` : undefined} />
            <Tile label="Open orders" value={String(d.kpi.openOrders)} sub={`${d.kpi.pendingBottles.toLocaleString("en-IN")} ${T.units} pending`} />
          </div>

          {([["sleeve", plural(T.sleeve)], ["cap", plural(T.cap)], ["box", plural(T.box)], ["other", "Other materials"]] as const).filter(([k]) => d.blocks[k].length).map(([k, label]) => (
            <section key={k} className={card}>
              <h2 className="font-semibold px-4 pt-4">{label}</h2>
              <div className="overflow-x-auto mt-2">
                <table className="w-full text-sm min-w-[560px]">
                  <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className="px-4 py-2 font-medium">SKU</th>{multi && <th className="px-2 py-2 font-medium">Plant</th>}<th className="px-2 py-2 font-medium text-right">Balance</th><th className="px-2 py-2 font-medium text-right">Reserved</th><th className="px-2 py-2 font-medium text-right">Free</th><th className="px-2 py-2 font-medium text-right">Days of cover</th><th className="px-4 py-2 font-medium">Status</th></tr></thead>
                  <tbody className="divide-y">
                    {d.blocks[k].map((x) => (
                      <tr key={x.plantId + x.itemId}>
                        <td className="px-4 py-2"><Link href={`/inventory/items/${x.itemId}`} className="hover:underline">{x.name}</Link>{x.clientSupplied && <span className="ml-1 text-[10px] text-muted-foreground">client&apos;s</span>}</td>
                        {multi && <td className="px-2 py-2 text-muted-foreground">{x.plant}</td>}
                        <td className={`px-2 py-2 text-right tabular-nums ${x.balance < 0 ? "text-red-600 font-semibold" : ""}`}>{qtyText(x.balance)}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{x.reserved ? qtyText(x.reserved) : "–"}</td>
                        <td className={`px-2 py-2 text-right tabular-nums font-medium ${x.free < 0 ? "text-orange-600" : ""}`}>{qtyText(x.free)}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{x.cover ?? "–"}</td>
                        <td className="px-4 py-2"><Chip s={x.badge} map={BADGE} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}

          <div className="grid lg:grid-cols-2 gap-5 items-start">
            <section className={card}>
              <h2 className="font-semibold px-4 pt-4">Finished goods</h2>
              {d.fg.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">Nothing packed in stock.</p> : (
                <ul className="divide-y mt-2 text-sm">
                  {d.fg.map((x) => (
                    <li key={x.productId + x.plant} className="flex items-center gap-3 px-4 py-2">
                      <Link href={`/inventory/items/${x.itemId}`} className="mr-auto truncate hover:underline">{x.name}{multi ? <span className="text-muted-foreground"> · {x.plant}</span> : null}</Link>
                      <span className="tabular-nums font-semibold">{x.boxes} {T.packs}</span>
                      <span className="tabular-nums text-xs text-muted-foreground w-36 text-right">{x.bottles.toLocaleString("en-IN")} {T.units}{x.loose ? ` (${x.loose} loose)` : ""}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {meta.sees.orders && (
              <section className={card}>
                <header className="flex items-center px-4 pt-4"><h2 className="font-semibold mr-auto">Order tracker</h2><Link href="/inventory/plant/orders" className="text-sm text-indigo-600 hover:underline">All orders</Link></header>
                {d.tracker.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">No open orders.</p> : (
                  <ul className="divide-y mt-2 text-sm">
                    {d.tracker.map((t) => (
                      <li key={t.id}><Link href={`/inventory/plant/orders/${t.id}`} className="block px-4 py-2 hover:bg-muted/40">
                        <span className="flex items-center gap-2"><span className="font-medium">{t.ref}</span><Chip s={t.status} /><span className="ml-auto text-xs text-muted-foreground">{t.requiredDate ? <span className={t.late ? "text-red-600 font-medium" : ""}>due {fmtDate(t.requiredDate)}</span> : null}</span></span>
                        <span className="block text-xs text-muted-foreground truncate">{t.party} · {t.product}</span>
                        <span className="mt-1 flex h-1.5 rounded-full bg-muted overflow-hidden"><span className="bg-indigo-500" style={{ width: `${Math.min(100, (t.packed / Math.max(1, t.orderedBoxes)) * 100)}%` }} /></span>
                        <span className="block text-[11px] text-muted-foreground mt-0.5">{t.packed}/{t.orderedBoxes} {T.packs} packed · {t.dispatched} dispatched</span>
                      </Link></li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
          {meta.can.setup && !meta.products.length && (
            <div className={`${card} p-4 text-sm flex items-center gap-3`}><ClipboardList className="w-4 h-4 text-indigo-500" /><span className="mr-auto">Start by setting up brands, materials, pack formats and products.</span><Link href="/inventory/plant/setup" className={btnPrimary}>Plant setup</Link></div>
          )}
        </>
      )}
    </Page>
  );
}

function Tile({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return <div className={`${card} p-3.5`}><p className="text-xs text-muted-foreground">{label}</p><p className="text-xl font-bold tabular-nums mt-0.5">{value}</p>{sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}</div>;
}
