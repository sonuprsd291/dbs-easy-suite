"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ArrowDownToLine, ArrowLeft, ArrowLeftRight, ArrowUpFromLine, Archive, ClipboardCheck, Pencil, ShoppingCart } from "lucide-react";
import { ItemForm } from "./items";
import { KindChip, MoveRef, Page, StockChip, Toast, TrackText, api, btnGhost, card, fmtDate, inr, qtyText, useConfirm, useInvMeta, withUnit, type Item, type Location, type Move, type Msg, type TrackInfo } from "./shared";

export function ItemPage({ id }: { id: string }) {
  const router = useRouter();
  const { meta } = useInvMeta();
  type Ord = { id: string; ref: string; vendorName: string; status: string; expectedDate: string | null; line?: { qty: number; received: number } };
  const [d, setD] = useState<{ item: Item; moves: Move[]; onOrder: number; orders: Ord[] } | null>(null);
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const { confirm, dialog } = useConfirm();
  const load = useCallback(() => api<{ item: Item; moves: Move[]; onOrder: number; orders: Ord[] }>(`/api/inventory/items/${id}`).then((r) => (r.ok ? setD(r.data) : setErr(r.data.error ?? "Couldn't load"))), [id]);
  useEffect(() => { void load(); }, [load]);
  const manager = meta?.role === "manager";
  const canRecord = meta && meta.role !== "viewer";

  async function archive() {
    if (!d) return;
    if (!(await confirm({ title: `Remove ${d.item.name}?`, body: "It disappears from Inventory and from the Billing item picker. Old invoices and the stock history keep it.", action: "Remove", danger: true }))) return;
    const r = await api(`/api/inventory/items/${id}`, { method: "DELETE" });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't remove" }); return; }
    router.push("/inventory/items");
  }

  if (err) return <Page><p role="alert" className="text-sm text-red-500">{err}</p></Page>;
  if (!d || !meta) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  const it = d.item;
  const q = `item=${it.id}`;
  const fact = (label: string, v: React.ReactNode) => <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium">{v || "–"}</dd></div>;

  return (
    <Page wide>
      <Link href="/inventory/items" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Items</Link>
      <div className="flex flex-wrap items-start gap-3">
        <div className="mr-auto min-w-0">
          <h1 className="text-2xl font-bold max-md:font-heading max-md:text-[24px] max-md:font-extrabold max-md:tracking-tight break-words">{it.name}</h1>
          <p className="text-sm text-muted-foreground">{[it.sku, it.category, it.trackStock ? null : "Stock not tracked"].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="text-right"><StockChip it={it} />{meta.seesCost && <p className="text-xs text-muted-foreground mt-1">{inr(it.value)} at cost</p>}</div>
      </div>

      {it.trackStock && canRecord && (
        <nav aria-label="Record stock for this item" className="flex flex-wrap gap-2">
          <Link className={btnGhost} href={`/inventory/stock?type=in&${q}`}><ArrowDownToLine className="w-4 h-4 text-green-600" /> Stock in</Link>
          <Link className={btnGhost} href={`/inventory/stock?type=out&${q}`}><ArrowUpFromLine className="w-4 h-4 text-orange-600" /> Stock out</Link>
          {meta.locations.length > 1 && <Link className={btnGhost} href={`/inventory/stock?type=transfer&${q}`}><ArrowLeftRight className="w-4 h-4 text-blue-600" /> Transfer</Link>}
          {manager && <Link className={btnGhost} href={`/inventory/stock?type=adjust&${q}`}><ClipboardCheck className="w-4 h-4 text-violet-600" /> Count</Link>}
          {manager && <Link className={btnGhost} href={`/inventory/purchases/new?${it.supplierId ? `supplier=${it.supplierId}&` : ""}lines=${it.id}:${Math.max(1, it.reorderLevel * 2 - it.qty - d.onOrder)}`}><ShoppingCart className="w-4 h-4 text-indigo-600" /> Order</Link>}
          {manager && <span className="sm:ml-auto flex gap-2">
            <button className={btnGhost} onClick={() => setEditing((e) => !e)}><Pencil className="w-4 h-4" /> {editing ? "Close" : "Edit"}</button>
            <button className={btnGhost} onClick={archive} aria-label="Remove item"><Archive className="w-4 h-4" /></button>
          </span>}
        </nav>
      )}
      {!it.trackStock && manager && <button className={btnGhost} onClick={() => setEditing((e) => !e)}><Pencil className="w-4 h-4" /> Edit</button>}

      {editing && <section className={`${card} p-4 md:p-5`}><ItemForm initial={it} onSaved={() => { setEditing(false); setMsg({ ok: true, text: "Saved" }); void load(); }} onCancel={() => setEditing(false)} /></section>}

      <div className="grid lg:grid-cols-3 gap-5 items-start">
        <section className={`${card} p-4`}>
          <h2 className="font-semibold mb-3">Details</h2>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {fact("Selling price", inr(it.rate, true))}
            {meta.seesCost && fact("Cost price", inr(it.costRate, true))}
            {fact("GST", `${it.gstRate}%`)}
            {fact("HSN / SAC", it.hsn)}
            {fact("Unit", it.unit)}
            {fact("Reorder level", it.reorderLevel ? withUnit(it.reorderLevel, it.unit) : null)}
            {fact("Barcode", it.barcode)}
            {fact("On order", d.onOrder ? withUnit(d.onOrder, it.unit) : null)}
            {it.tracking !== "none" && fact("Tracked by", it.tracking === "serial" ? "Serial number" : "Batch and expiry")}
          </dl>
          {d.orders.length > 0 && (
            <ul className="mt-3 pt-3 border-t space-y-1 text-sm">
              {d.orders.map((o) => <li key={o.id}><Link href={`/inventory/purchases/${o.id}`} className="text-indigo-600 hover:underline">{o.ref}</Link> <span className="text-muted-foreground">· {o.vendorName}{o.line ? ` · ${qtyText(o.line.qty - o.line.received)} due` : ""}{o.expectedDate ? ` by ${fmtDate(o.expectedDate)}` : ""}</span></li>)}
            </ul>
          )}
          {it.description && <p className="text-sm text-muted-foreground mt-3 whitespace-pre-wrap">{it.description}</p>}
        </section>
        <section className={`${card} lg:col-span-2`}>
          <h2 className="font-semibold px-4 pt-4">Stock by location</h2>
          <ul className="divide-y mt-2">
            {meta.locations.map((l) => {
              const n = it.byLocation[l.id] ?? 0;
              return (
                <li key={l.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="mr-auto">{l.name}{l.isDefault && <span className="text-xs text-muted-foreground"> · main</span>}</span>
                  {meta.seesCost && <span className="text-muted-foreground tabular-nums">{inr(Math.round(Math.max(0, n) * it.costRate))}</span>}
                  <span className={`font-semibold tabular-nums w-24 text-right ${n < 0 ? "text-red-600" : ""}`}>{withUnit(n, it.unit)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {it.tracking !== "none" && <TrackingCard item={it} locations={meta.locations} />}

      <section className={card}>
        <h2 className="font-semibold px-4 pt-4">Stock history</h2>
        {d.moves.length === 0 ? <p className="px-4 py-6 text-sm text-muted-foreground">No movements yet.</p> : (
          <div className="overflow-x-auto mt-2">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className="px-4 py-2 font-medium">Date</th><th className="px-2 py-2 font-medium">Entry</th><th className="px-2 py-2 font-medium">Location</th><th className="px-2 py-2 font-medium text-right">Change</th><th className="px-2 py-2 font-medium text-right">Balance there</th><th className="px-4 py-2 font-medium">By · note</th></tr></thead>
              <tbody className="divide-y">
                {d.moves.map((m) => (
                  <tr key={m.id} className={m.reversedBy ? "opacity-60" : ""}>
                    <td className="px-4 py-2 whitespace-nowrap">{fmtDate(m.date)}</td>
                    <td className="px-2 py-2 whitespace-nowrap"><span className="inline-flex items-center gap-1.5"><MoveRef m={m} /><KindChip kind={m.kind} /></span></td>
                    <td className="px-2 py-2">{m.locationName}<TrackText m={m} /></td>
                    <td className={`px-2 py-2 text-right tabular-nums font-medium ${m.qty > 0 ? "text-green-700 dark:text-green-400" : "text-orange-700 dark:text-orange-400"}`}>{m.qty > 0 ? "+" : "−"}{qtyText(Math.abs(m.qty))}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{qtyText(m.balance)}</td>
                    <td className="px-4 py-2 text-muted-foreground"><span className="line-clamp-1">{[m.userName, m.note, m.reversedBy ? "undone" : null].filter(Boolean).join(" · ")}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {dialog}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

/** Serial numbers in stock, or batches with their expiry, by location */
function TrackingCard({ item, locations }: { item: Item; locations: Location[] }) {
  const [t, setT] = useState<TrackInfo | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => { void api<TrackInfo>(`/api/inventory/items/${item.id}/tracking`).then((r) => r.ok && setT(r.data)); }, [item.id, item.qty]);
  const locName = (id: string | null) => locations.find((l) => l.id === id)?.name ?? "";
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  if (!t) return <div className="skeleton h-32 rounded-2xl" />;
  if (item.tracking === "serial") {
    const shown = t.serials.filter((s) => !q.trim() || s.serial.toLowerCase().includes(q.trim().toLowerCase()));
    return (
      <section className={card}>
        <header className="flex flex-wrap items-center gap-2 px-4 pt-4"><h2 className="font-semibold mr-auto">Serial numbers in stock · {t.serials.length}</h2>
          {t.serials.length > 8 && <input aria-label="Find a serial number" className="rounded-lg border bg-background px-2.5 py-1.5 text-sm" placeholder="Find…" value={q} onChange={(e) => setQ(e.target.value)} />}</header>
        {t.serials.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">None in stock.</p> : (
          <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-4 px-4 py-3 text-sm">
            {shown.slice(0, 300).map((s) => <li key={s.serial} className="flex items-center gap-2 py-1 border-b border-dashed"><Link href={`/inventory/serials?q=${encodeURIComponent(s.serial)}`} className="font-mono mr-auto hover:underline truncate">{s.serial}</Link><span className="text-xs text-muted-foreground">{locName(s.locationId)}</span></li>)}
          </ul>
        )}
      </section>
    );
  }
  return (
    <section className={card}>
      <h2 className="font-semibold px-4 pt-4">Batches in stock · {t.batches.length}</h2>
      {t.batches.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">None in stock.</p> : (
        <div className="overflow-x-auto mt-2">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className="px-4 py-2 font-medium">Batch</th><th className="px-2 py-2 font-medium">Expiry</th><th className="px-2 py-2 font-medium">Where</th><th className="px-4 py-2 font-medium text-right">Qty</th></tr></thead>
            <tbody className="divide-y">
              {t.batches.map((b) => {
                const gone = !!b.expiry && b.expiry < today;
                const soon = !!b.expiry && !gone && b.expiry <= new Date(Date.parse(today) + 30 * 864e5).toISOString().slice(0, 10);
                return (
                  <tr key={b.id}>
                    <td className="px-4 py-2 font-mono">{b.batchNo}</td>
                    <td className={`px-2 py-2 whitespace-nowrap ${gone ? "text-red-600 font-medium" : soon ? "text-amber-600" : ""}`}>{b.expiry ? fmtDate(b.expiry) : "–"}{gone ? " · expired" : ""}</td>
                    <td className="px-2 py-2 text-muted-foreground">{Object.entries(b.byLocation).map(([l, n]) => `${locName(l)} ${qtyText(n)}`).join(" · ")}</td>
                    <td className="px-4 py-2 text-right tabular-nums font-medium">{withUnit(b.qty, item.unit)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
