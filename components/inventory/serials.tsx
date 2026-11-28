"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ScanLine } from "lucide-react";
import { EmptyState } from "@/components/ui/stat-card";
import { KindChip, Page, PageHead, api, btnPrimary, card, field, fmtDate, type Move } from "./shared";

type Found = { serial: string; status: "in" | "out"; locationId: string | null; locationName: string | null; itemId: string; itemName: string; history: Move[] };

/** Find a serial number: where it is now, and every movement it was part of (for warranty and returns) */
export function SerialLookup() {
  const sp = useSearchParams();
  const router = useRouter();
  const q0 = sp.get("q") ?? "";
  const [q, setQ] = useState(q0);
  const [rows, setRows] = useState<Found[] | null>(null);
  useEffect(() => {
    setQ(q0);
    if (!q0.trim()) { setRows(null); return; }
    setRows(null);
    void api<{ serials: Found[] }>(`/api/inventory/serials?q=${encodeURIComponent(q0)}`).then((r) => setRows(r.ok ? r.data.serials : []));
  }, [q0]);
  return (
    <Page>
      <PageHead title="Serial numbers" sub="Where a piece is now, and when it came in and went out" />
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); router.replace(`/inventory/serials?q=${encodeURIComponent(q.trim())}`); }}>
        <input aria-label="Serial number" autoFocus className={`${field} !py-2 font-mono`} placeholder="Scan or type a serial number" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className={btnPrimary} disabled={!q.trim()}>Find</button>
      </form>
      {q0 && rows === null ? <div className="skeleton h-40 rounded-2xl" /> : rows && rows.length === 0 ? (
        <div className={card}><EmptyState icon={ScanLine} title="Not found" text={`No item has a serial number like “${q0}”.`} /></div>
      ) : rows?.map((s) => (
        <section key={s.itemId + s.serial} className={card}>
          <header className="flex flex-wrap items-center gap-2 px-4 pt-4">
            <span className="font-mono font-semibold">{s.serial}</span>
            <span className={`text-[11px] rounded-full px-2 py-0.5 font-medium ${s.status === "in" ? "bg-green-500/10 text-green-700 dark:text-green-400" : "bg-muted text-muted-foreground"}`}>{s.status === "in" ? `In stock · ${s.locationName ?? ""}` : "Gone out"}</span>
            <Link href={`/inventory/items/${s.itemId}`} className="text-sm text-indigo-600 hover:underline ml-auto">{s.itemName}</Link>
          </header>
          <ul className="divide-y mt-2 text-sm">
            {s.history.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-2 px-4 py-2">
                <Link href={`/inventory/history?group=${m.groupId}`} className="tabular-nums font-medium hover:underline">#{m.number}</Link><KindChip kind={m.kind} />
                <span className="text-muted-foreground mr-auto">{fmtDate(m.date)} · {m.qty > 0 ? "into" : "out of"} {m.locationName}{m.userName ? ` · ${m.userName}` : ""}</span>
                {m.refType === "po" && m.refId && <Link href={`/inventory/purchases/${m.refId}`} className="text-xs text-indigo-600 hover:underline">Purchase order</Link>}
                {m.note && <span className="basis-full text-xs text-muted-foreground">{m.note}</span>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Page>
  );
}
