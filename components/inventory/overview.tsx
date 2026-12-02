"use client";

import { PhoneHero } from "@/components/mobile/ui";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, ScanLine, AlertTriangle, ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Boxes, ClipboardCheck, Plus, ShoppingCart, Warehouse } from "lucide-react";
import { EmptyState } from "@/components/ui/stat-card";
import { KindChip, Page, PageHead, api, btnGhost, btnPrimary, card, fmtDate, inr, qtyText, useInvMeta, withUnit, type Move } from "./shared";

type Dash = {
  tracked: number; value: number; outOfStock: number; lowCount: number; untracked: number;
  low: { id: string; name: string; sku: string | null; qty: number; reorderLevel: number; unit: string | null }[];
  locations: { id: string; name: string; value: number; items: number }[];
  month: { inValue: number; outValue: number; adjustValue: number };
  recent: Move[];
  expiring: { id: string; itemId: string; batchNo: string; expiry: string; itemName: string; unit: string | null; qty: number; expired: boolean }[];
  uses: { serial: number; batch: number };
  orders: { drafts: number; open: number; late: number };
};

/** Group movement lines back into movements for the "Recent" list */
export function groupMoves(rows: Move[]) {
  const out: { head: Move; lines: Move[] }[] = [];
  for (const r of rows) {
    const g = out.find((x) => x.head.groupId === r.groupId);
    if (g) g.lines.push(r); else out.push({ head: r, lines: [r] });
  }
  return out;
}

export function InventoryOverview() {
  const { meta } = useInvMeta();
  const [d, setD] = useState<Dash | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api<Dash>("/api/inventory/dashboard").then((r) => (r.ok ? setD(r.data) : setErr(r.data.error ?? "Couldn't load"))); }, []);
  const canRecord = meta && meta.role !== "viewer";
  const manager = meta?.role === "manager";
  const cost = meta?.seesCost;

  return (
    <Page wide>
      <PageHead title="Inventory" sub="What you have, where it is, and what's running low">
        {manager && <Link href="/inventory/items?new=1" data-phone-hide className={btnGhost}><Plus className="w-4 h-4" /> New item</Link>}
        {canRecord && <Link href="/inventory/stock" data-phone-hide className={btnPrimary}><ArrowLeftRight className="w-4 h-4" /> Record stock</Link>}
      </PageHead>
      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
      {!d ? <div className="skeleton h-96 rounded-2xl" /> : d.tracked === 0 ? (
        <section className={card}>
          <EmptyState icon={Boxes} title="Start your stock list" text={d.untracked
            ? `You have ${d.untracked} item${d.untracked === 1 ? "" : "s"} in Billing. Track their stock here, or add new items with their opening stock.`
            : "Add the items you keep in stock, with how many you have in each location. Or import them from a spreadsheet."}>
            {manager && <div className="flex flex-wrap justify-center gap-2">
              {d.untracked > 0 && <Link href="/inventory/items?track=1" className={btnPrimary}>Track Billing items</Link>}
              <Link href="/inventory/items?new=1" className={d.untracked ? btnGhost : btnPrimary}><Plus className="w-4 h-4" /> New item</Link>
              <Link href="/inventory/items?import=1" className={btnGhost}>Import from a spreadsheet</Link>
            </div>}
          </EmptyState>
        </section>
      ) : (
        <>
          <PhoneHero label={cost ? "Stock value, at cost" : "Items tracked"} value={cost ? inr(d.value) : d.tracked.toLocaleString("en-IN")} note={`${d.tracked - d.outOfStock} in stock`}
            tiles={[{ label: "Running low", value: d.lowCount, tone: d.lowCount ? "amber" : undefined, href: "/inventory/items?low=1" }, { label: "Out of stock", value: d.outOfStock, tone: d.outOfStock ? "red" : undefined, href: "/inventory/items?out=1" }, { label: "Locations", value: d.locations.length, href: "/inventory/items" }]} />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 max-md:hidden">
            <Tile label="Items tracked" value={d.tracked.toLocaleString("en-IN")} sub={`${d.tracked - d.outOfStock} in stock`} href="/inventory/items" />
            <Tile label="Low stock" value={String(d.lowCount)} sub="at or below reorder level" tone={d.lowCount ? "amber" : undefined} href="/inventory/items?low=1" />
            <Tile label="Out of stock" value={String(d.outOfStock)} sub="nothing left" tone={d.outOfStock ? "red" : undefined} href="/inventory/items?out=1" />
            {cost ? <Tile label="Stock value" value={inr(d.value)} sub="at cost" href="/inventory/items" />
              : <Tile label="Locations" value={String(d.locations.length)} sub="stores and warehouses" href="/inventory/items" />}
          </div>

          {canRecord && (
            <nav aria-label="Record stock" className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <Quick href="/inventory/stock?type=in" icon={ArrowDownToLine} label="Stock in" tone="text-green-600" />
              <Quick href="/inventory/stock?type=out" icon={ArrowUpFromLine} label="Stock out" tone="text-orange-600" />
              <Quick href="/inventory/stock?type=transfer" icon={ArrowLeftRight} label="Transfer" tone="text-blue-600" />
              {manager ? <Quick href="/inventory/stock?type=adjust" icon={ClipboardCheck} label="Stock count" tone="text-violet-600" /> : <Quick href="/inventory/history" icon={ClipboardCheck} label="History" tone="text-violet-600" />}
            </nav>
          )}

          {(d.orders.open > 0 || d.orders.drafts > 0) && (
            <Link href="/inventory/purchases?status=open" className={`${card} flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm hover:bg-muted/30`}>
              <ShoppingCart className="w-4 h-4 text-indigo-500" /><span className="font-medium">Purchase orders</span>
              <span className="text-muted-foreground">{d.orders.open} waiting for goods{d.orders.drafts ? ` · ${d.orders.drafts} draft${d.orders.drafts === 1 ? "" : "s"}` : ""}</span>
              {d.orders.late > 0 && <span className="text-red-600 font-medium">{d.orders.late} late</span>}
            </Link>
          )}

          <div className="grid lg:grid-cols-5 gap-5 items-start">
            <section className={`${card} lg:col-span-3`}>
              <header className="flex items-center gap-2 px-4 pt-4"><AlertTriangle className="w-4 h-4 text-amber-500" /><h2 className="font-semibold mr-auto">Running low</h2>
                {d.lowCount > d.low.length && <Link href="/inventory/items?low=1" className="text-sm text-indigo-600 hover:underline">All {d.lowCount}</Link>}</header>
              {d.low.length === 0 ? <p className="px-4 py-6 text-sm text-muted-foreground">Nothing is at its reorder level. Set a reorder level on an item to be told when it runs low.</p> : (
                <ul className="divide-y mt-2">
                  {d.low.map((i) => (
                    <li key={i.id}><Link href={`/inventory/items/${i.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40">
                      <span className="min-w-0 mr-auto"><span className="block font-medium truncate">{i.name}</span><span className="block text-xs text-muted-foreground">{i.sku ? `${i.sku} · ` : ""}{i.reorderLevel ? `reorder at ${qtyText(i.reorderLevel)}` : "out of stock"}</span></span>
                      <span className={`text-sm font-semibold tabular-nums ${i.qty <= 0 ? "text-red-600" : "text-amber-600"}`}>{withUnit(i.qty, i.unit)}</span>
                    </Link></li>
                  ))}
                </ul>
              )}
            </section>
            <section className={`${card} lg:col-span-2 p-4`}>
              <h2 className="font-semibold flex items-center gap-2"><Warehouse className="w-4 h-4 text-indigo-500" /> By location</h2>
              <ul className="mt-3 space-y-2.5">
                {d.locations.map((l) => {
                  const max = Math.max(1, ...d.locations.map((x) => (cost ? x.value : x.items)));
                  const v = cost ? l.value : l.items;
                  return (
                    <li key={l.id} className="text-sm">
                      <div className="flex items-baseline gap-2"><span className="mr-auto truncate">{l.name}</span><span className="tabular-nums text-muted-foreground text-xs">{l.items} item{l.items === 1 ? "" : "s"}</span>{cost && <span className="tabular-nums font-medium">{inr(l.value)}</span>}</div>
                      <div className="h-1.5 rounded-full bg-muted mt-1 overflow-hidden"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${(v / max) * 100}%` }} /></div>
                    </li>
                  );
                })}
              </ul>
              {cost && (
                <dl className="mt-4 pt-3 border-t grid grid-cols-2 gap-2 text-sm">
                  <dt className="text-muted-foreground">In · 30 days</dt><dd className="text-right tabular-nums text-green-700 dark:text-green-400">{inr(d.month.inValue)}</dd>
                  <dt className="text-muted-foreground">Out · 30 days</dt><dd className="text-right tabular-nums text-orange-700 dark:text-orange-400">{inr(d.month.outValue)}</dd>
                  {d.month.adjustValue !== 0 && <><dt className="text-muted-foreground">Count differences</dt><dd className="text-right tabular-nums">{inr(d.month.adjustValue)}</dd></>}
                </dl>
              )}
            </section>
          </div>

          {d.expiring.length > 0 && (
            <section id="expiring" className={`${card} scroll-mt-4`}>
              <header className="flex items-center gap-2 px-4 pt-4"><CalendarClock className="w-4 h-4 text-red-500" /><h2 className="font-semibold mr-auto">Expiring soon</h2><span className="text-xs text-muted-foreground">within {meta?.settings.expiryDays ?? 30} days</span></header>
              <ul className="divide-y mt-2">
                {d.expiring.slice(0, 15).map((b) => (
                  <li key={b.id}><Link href={`/inventory/items/${b.itemId}`} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/40">
                    <span className="min-w-0 mr-auto"><span className="block font-medium truncate">{b.itemName}</span><span className="block text-xs text-muted-foreground">Batch {b.batchNo} · {withUnit(b.qty, b.unit)}</span></span>
                    <span className={`text-xs font-medium whitespace-nowrap ${b.expired ? "text-red-600" : "text-amber-600"}`}>{b.expired ? "Expired " : ""}{fmtDate(b.expiry)}</span>
                  </Link></li>
                ))}
              </ul>
            </section>
          )}
          {d.uses.serial > 0 && <SerialFind />}

          <section className={card}>
            <header className="flex items-center px-4 pt-4"><h2 className="font-semibold mr-auto">Recent stock movements</h2><Link href="/inventory/history" className="text-sm text-indigo-600 hover:underline">Stock history</Link></header>
            {d.recent.length === 0 ? <p className="px-4 py-6 text-sm text-muted-foreground">No movements yet.</p> : (
              <ul className="divide-y mt-2">
                {groupMoves(d.recent).slice(0, 8).map(({ head, lines }) => (
                  <li key={head.groupId}><Link href={`/inventory/history?group=${head.groupId}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40 text-sm">
                    <KindChip kind={head.kind} />
                    <span className="min-w-0 mr-auto"><span className="block truncate">{lines.filter((l) => head.kind !== "transfer" || l.qty > 0).map((l) => `${l.itemName} ×${qtyText(Math.abs(l.qty))}`).join(", ")}</span>
                      <span className="block text-xs text-muted-foreground truncate">#{head.number} · {fmtDate(head.date)} · {head.kind === "transfer" ? `${lines.find((l) => l.qty < 0)?.locationName} → ${lines.find((l) => l.qty > 0)?.locationName}` : head.locationName}{head.userName ? ` · ${head.userName}` : ""}</span></span>
                  </Link></li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </Page>
  );
}

function SerialFind() {
  const router = useRouter();
  const [q, setQ] = useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) router.push(`/inventory/serials?q=${encodeURIComponent(q.trim())}`); }} className={`${card} flex items-center gap-2 px-4 py-3`}>
      <ScanLine className="w-4 h-4 text-indigo-500 shrink-0" />
      <input aria-label="Find a serial number" className="flex-1 min-w-0 bg-transparent text-sm outline-none" placeholder="Find a serial number: where it is, when it came and went" value={q} onChange={(e) => setQ(e.target.value)} />
      <button className={btnGhost} disabled={!q.trim()}>Find</button>
    </form>
  );
}

function Tile({ label, value, sub, href, tone }: { label: string; value: string; sub: string; href: string; tone?: "amber" | "red" }) {
  return (
    <Link href={href} className={`${card} p-4 hover:bg-muted/30`}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-2xl font-bold tabular-nums mt-0.5 ${tone === "red" ? "text-red-600" : tone === "amber" ? "text-amber-600" : ""}`}>{value}</p>
      <p className="text-xs text-muted-foreground">{sub}</p>
    </Link>
  );
}
function Quick({ href, icon: Icon, label, tone }: { href: string; icon: typeof Plus; label: string; tone: string }) {
  return <Link href={href} className={`${card} flex items-center gap-2 px-3 py-3 text-sm font-medium hover:bg-muted/30`}><Icon className={`w-4 h-4 ${tone}`} /> {label}</Link>;
}
