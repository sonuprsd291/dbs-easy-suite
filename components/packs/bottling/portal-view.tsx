"use client";

import { useEffect, useState } from "react";
import { Package, Truck, Boxes } from "lucide-react";
import { DEFAULT_TERMS, type Terms } from "@/lib/packs/bottling/terms";

type View = {
  business: string; party: string; asOf: string; terms?: Terms;
  orders: { ref: string; date: string; product: string; bottles: number; boxes: number; perBox: number; packed: number; dispatched: number; status: string; open: boolean; requiredDate: string | null; deliverTo: string | null }[];
  dispatches: { challan: string; date: string; order: string; product: string; boxes: number; bottles: number; replacement: number; vehicle: string | null; invoiceNo: string | null; deliverTo: string | null }[];
  material: { name: string; received: number; used: number; wasted: number; adjusted: number; held: number }[];
};
const d = (s: string) => new Date(s + (s.length === 10 ? "T00:00:00" : "")).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const n = (x: number) => x.toLocaleString("en-IN");

/** Client portal: their orders, packed, dispatches and their material we hold. Read-only, by secret link. */
export function PlantPortal({ token }: { token: string }) {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"open" | "all">("open");
  useEffect(() => { void fetch(`/api/pub-plant/${encodeURIComponent(token)}`).then(async (r) => (r.ok ? setV(await r.json()) : setErr("This link isn't valid any more. Ask us for a new one."))).catch(() => setErr("Couldn't load. Check your connection and refresh.")); }, [token]);
  if (err) return <main className="min-h-screen grid place-items-center p-6"><p className="text-muted-foreground text-center">{err}</p></main>;
  if (!v) return <main className="min-h-screen p-4"><div className="skeleton h-96 max-w-3xl mx-auto rounded-2xl" /></main>;
  const T = v.terms ?? DEFAULT_TERMS;
  const os = v.orders.filter((o) => tab === "all" || o.open);
  const card = "rounded-2xl border bg-card";
  return (
    <main className="min-h-screen bg-muted/30 px-4 py-6 md:py-10">
      <div className="max-w-3xl mx-auto space-y-5">
        <header>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">{v.business}</p>
          <h1 className="text-2xl font-bold">{v.party}</h1>
          <p className="text-xs text-muted-foreground">Live status · updated {new Date(v.asOf).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>
        </header>

        <section className="space-y-2">
          <div className="flex items-center gap-2"><h2 className="font-semibold flex items-center gap-1.5 mr-auto"><Package className="w-4 h-4" /> Orders</h2>
            <div className="inline-flex rounded-lg border p-0.5 text-sm bg-card">{(["open", "all"] as const).map((t) => <button key={t} onClick={() => setTab(t)} className={`px-3 h-7 rounded-md ${tab === t ? "bg-foreground text-background" : ""}`}>{t === "open" ? "Open" : "All"}</button>)}</div></div>
          {os.length === 0 ? <p className={`${card} p-4 text-sm text-muted-foreground`}>{tab === "open" ? "No open orders." : "No orders yet."}</p> : (
            <ul className="space-y-2">{os.map((o) => {
              const pct = (x: number) => (o.boxes ? Math.min(100, Math.round((x / o.boxes) * 100)) : 0);
              return (
                <li key={o.ref} className={`${card} p-4`}>
                  <div className="flex flex-wrap items-baseline gap-x-2"><span className="font-semibold">{o.ref}</span><span className="text-sm">{o.product}</span><span className="ml-auto text-xs rounded-full bg-muted px-2 py-0.5">{o.status}</span></div>
                  <p className="text-xs text-muted-foreground mt-0.5">Ordered {d(o.date)} · {n(o.bottles)} {T.units} ({n(o.boxes)} {T.packs} of {o.perBox}){o.requiredDate ? ` · needed by ${d(o.requiredDate)}` : ""}{o.deliverTo ? ` · to ${o.deliverTo}` : ""}</p>
                  <div className="mt-3 space-y-1.5 text-sm">
                    {[["Packed", o.packed, "bg-indigo-500"], ["Dispatched", o.dispatched, "bg-green-600"]].map(([l, x, c]) => (
                      <div key={l as string} className="grid grid-cols-[84px_1fr_auto] items-center gap-2"><span className="text-xs text-muted-foreground">{l}</span>
                        <div className="h-2 rounded-full bg-muted overflow-hidden" role="progressbar" aria-label={`${l} ${x} of ${o.boxes} ${T.packs}`} aria-valuenow={pct(x as number)} aria-valuemin={0} aria-valuemax={100}><div className={`h-full ${c}`} style={{ width: `${pct(x as number)}%` }} /></div>
                        <span className="tabular-nums text-xs">{n(x as number)} / {n(o.boxes)}</span></div>
                    ))}
                  </div>
                </li>
              );
            })}</ul>
          )}
        </section>

        <section className="space-y-2">
          <h2 className="font-semibold flex items-center gap-1.5"><Truck className="w-4 h-4" /> Dispatches</h2>
          {v.dispatches.length === 0 ? <p className={`${card} p-4 text-sm text-muted-foreground`}>Nothing dispatched yet.</p> : (
            <ul className={`${card} divide-y`}>{v.dispatches.map((x) => (
              <li key={x.challan} className="px-4 py-3 text-sm">
                <div className="flex flex-wrap gap-x-2"><span className="font-semibold">{x.challan}</span><span className="text-muted-foreground">{d(x.date)} · {x.order}</span><span className="ml-auto tabular-nums font-medium">{n(x.boxes)} {T.packs}</span></div>
                <p className="text-xs text-muted-foreground">{x.product} · {n(x.bottles)} {T.units}{x.replacement ? ` · +${x.replacement} replacement` : ""}{x.vehicle ? ` · vehicle ${x.vehicle}` : ""}{x.invoiceNo ? ` · invoice ${x.invoiceNo}` : ""}{x.deliverTo ? ` · to ${x.deliverTo}` : ""}</p>
              </li>))}</ul>
          )}
        </section>

        {v.material.length > 0 && (
          <section className="space-y-2">
            <h2 className="font-semibold flex items-center gap-1.5"><Boxes className="w-4 h-4" /> Your material with us</h2>
            <div className={`${card} overflow-x-auto`}><table className="w-full text-sm min-w-[480px]">
              <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className="px-4 py-2 font-medium">Material</th><th className="px-2 py-2 font-medium text-right">Received</th><th className="px-2 py-2 font-medium text-right">Used</th><th className="px-2 py-2 font-medium text-right">Wasted</th><th className="px-4 py-2 font-medium text-right">Balance held</th></tr></thead>
              <tbody className="divide-y">{v.material.map((m, i) => <tr key={i}><td className="px-4 py-2">{m.name}</td><td className="px-2 py-2 text-right tabular-nums">{n(m.received)}</td><td className="px-2 py-2 text-right tabular-nums">{n(m.used)}</td><td className="px-2 py-2 text-right tabular-nums">{n(m.wasted)}</td><td className="px-4 py-2 text-right tabular-nums font-semibold">{n(m.held)}</td></tr>)}</tbody>
            </table></div>
            {v.material.some((m) => m.adjusted) && <p className="text-xs text-muted-foreground">Balance also reflects stock counts and returns.</p>}
          </section>
        )}
      </div>
    </main>
  );
}
