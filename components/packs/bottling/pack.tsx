"use client";

import { DEFAULT_TERMS, up, type Terms } from "@/lib/packs/bottling/terms";

/** Private Label Plant pack: everything it adds to the base, slot by slot (inside Inventory). */
import Link from "next/link";
import { useEffect, useState } from "react";
import { BarChart3, Boxes, ClipboardList, Factory, Gauge, ListChecks, PackageCheck, Settings2, Truck } from "lucide-react";
import type { PackClient } from "@/components/packs/registry";
import { SEES, can, plantRole } from "@/lib/packs/bottling/roles";

type Who = { role: string; appRoles?: Record<string, string | undefined> };
const sees = (what: keyof typeof SEES) => (u: Who) => SEES[what].includes(plantRole(u));

function PlantHomeCard() {
  const [d, setD] = useState<{ kpi: { filled: number; boxes: number; sleevePct: number; fgBoxes: number; openOrders: number }; pending: number; blocks: Record<string, { badge: string }[]>; terms?: Terms } | null>(null);
  const t = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  useEffect(() => { void fetch(`/api/bottling/dashboard?from=${t}&to=${t}`).then((r) => (r.ok ? r.json() : null)).then(setD).catch(() => {}); }, [t]);
  if (!d) return null;
  const alerts = Object.values(d.blocks).flat().filter((x) => x.badge !== "ok").length;
  const T = d.terms ?? DEFAULT_TERMS;
  return (
    <Link href="/inventory/plant" className="block rounded-xl border bg-card p-4 hover:bg-muted/30">
      <p className="text-sm font-semibold flex items-center gap-2"><Factory className="w-4 h-4 text-indigo-500" /> Plant today</p>
      <div className="mt-2 grid grid-cols-2 sm:grid-cols-5 gap-3 text-sm">
        <div><p className="text-xs text-muted-foreground">{up(T.units)} {T.filled}</p><p className="font-bold tabular-nums">{d.kpi.filled.toLocaleString("en-IN")}</p></div>
        <div><p className="text-xs text-muted-foreground">{up(T.packs)} packed</p><p className="font-bold tabular-nums">{d.kpi.boxes}</p></div>
        <div><p className="text-xs text-muted-foreground">Finished {T.packs}</p><p className="font-bold tabular-nums">{d.kpi.fgBoxes}</p></div>
        <div><p className="text-xs text-muted-foreground">Open orders</p><p className="font-bold tabular-nums">{d.kpi.openOrders}</p></div>
        <div><p className="text-xs text-muted-foreground">Needs attention</p><p className={`font-bold tabular-nums ${alerts || d.pending ? "text-amber-600" : ""}`}>{alerts} stock · {d.pending} to approve</p></div>
      </div>
    </Link>
  );
}

export const bottlingPack: PackClient = {
  id: "bottling",
  app: "inventory",
  paths: ["/inventory/plant"],
  nav: [
    { icon: Gauge, label: "Plant dashboard", href: "/inventory/plant", group: "Plant" },
    { icon: ListChecks, label: "Getting started", href: "/inventory/plant/guide", group: "Plant" },
    { icon: ClipboardList, label: "Sales orders", href: "/inventory/plant/orders", group: "Plant", visible: sees("orders") },
    { icon: PackageCheck, label: "Goods inward", href: "/inventory/plant/inward", group: "Plant", visible: sees("grn") },
    { icon: Factory, label: "Production entry", href: "/inventory/plant/production", group: "Plant", visible: sees("runs") },
    { icon: Truck, label: "Dispatch", href: "/inventory/plant/dispatch", group: "Plant", visible: sees("dispatch") },
    { icon: Boxes, label: "Plant stock", href: "/inventory/plant/stock", group: "Plant" },
    { icon: BarChart3, label: "Plant reports", href: "/inventory/plant/reports", group: "Plant" },
    { icon: Settings2, label: "Plant setup", href: "/inventory/plant/setup", group: "Setup", visible: (u: Who) => can(plantRole(u), "setup") },
  ],
  homeCards: [PlantHomeCard],
  // The plant pages cover these; staff seeing both "Production" and "Production entry" would be confused
  hideNav: ["/inventory/items", "/inventory/stock", "/inventory/production", "/inventory/history"],
  mobileMenu: { inventory: ["/inventory/plant", "/inventory/plant/production", "/inventory/plant/dispatch", "/inventory/plant/inward"] },
};
