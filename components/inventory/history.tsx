"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Download, History as HistoryIcon, Undo2 } from "lucide-react";
import { EmptyState } from "@/components/ui/stat-card";
import { groupMoves } from "./overview";
import { KIND, KindChip, Page, PageHead, RefLink, Toast, TrackText, api, btnGhost, card, downloadCsv, fmtDate, inr, qtyText, useConfirm, useInvMeta, type Move, type Msg } from "./shared";
import { SelectField } from "@/components/ui/select-field";

export function StockHistory() {
  const sp = useSearchParams();
  const router = useRouter();
  const group = sp.get("group");
  const { meta } = useInvMeta();
  const [rows, setRows] = useState<Move[] | null>(null);
  const [kind, setKind] = useState("");
  const [loc, setLoc] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const { confirm, dialog } = useConfirm();
  const load = useCallback(() => {
    const p = new URLSearchParams();
    if (group) p.set("group", group);
    else { if (kind) p.set("kind", kind); if (loc) p.set("locationId", loc); if (from) p.set("from", from); if (to) p.set("to", to); p.set("limit", "3000"); }
    setRows(null);
    return api<{ moves: Move[] }>(`/api/inventory/moves?${p}`).then((r) => setRows(r.ok ? r.data.moves : []));
  }, [group, kind, loc, from, to]);
  useEffect(() => { void load(); }, [load]);

  const groups = useMemo(() => {
    const t = q.trim().toLowerCase();
    return groupMoves(rows ?? []).filter((g) => !t || g.lines.some((l) => l.itemName.toLowerCase().includes(t)) || (g.head.note ?? "").toLowerCase().includes(t) || g.lines.some((l) => l.serials.some((s) => s.toLowerCase() === t) || l.batchNo?.toLowerCase() === t) || `#${g.head.number}` === t);
  }, [rows, q]);
  const manager = meta?.role === "manager";

  async function undo(g: { head: Move }) {
    if (!(await confirm({ title: `Undo #${g.head.number}?`, body: "Books the opposite of every line, dated today. Both stay in the history.", action: "Undo" }))) return;
    const r = await api<{ groupId: string; number: number }>(`/api/inventory/moves/${g.head.groupId}`, { method: "POST" });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't undo" }); return; }
    setMsg({ ok: true, text: `Undone as #${r.data.number}` });
    void load();
  }
  function exportCsv() {
    downloadCsv("stock-history.csv", [["Entry", "Date", "Type", "Item", "Location", "Change", "Balance there", ...(meta?.seesCost ? ["Cost"] : []), "By", "Note"],
      ...(rows ?? []).map((m) => [m.number, m.date, KIND[m.kind]?.label ?? m.kind, m.itemName, m.locationName, m.qty, m.balance, ...(meta?.seesCost ? [(m.costRate / 100).toFixed(2)] : []), m.userName, m.note])]);
  }
  const sel = "rounded-lg border bg-background px-2.5 py-2 text-sm";

  return (
    <Page wide>
      {group ? <button onClick={() => router.push("/inventory/history")} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> All movements</button> : null}
      <PageHead title={group && groups[0] ? `Movement #${groups[0].head.number}` : "Stock history"} sub={group ? undefined : "Every change to stock: who, when, where and why"}>
        {!group && <button data-phone-hide className={btnGhost} onClick={exportCsv} disabled={!rows?.length}><Download className="w-4 h-4" /> CSV</button>}
      </PageHead>
      {!group && (
        <div className="flex flex-wrap gap-2">
          <input aria-label="Search item or note" className={`${sel} flex-1 min-w-[180px]`} placeholder="Search item, note, #number, serial or batch" value={q} onChange={(e) => setQ(e.target.value)} />
          <SelectField aria-label="Type" className={sel} value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All types</option>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</SelectField>
          {(meta?.locations.length ?? 0) > 1 && <SelectField aria-label="Location" className={sel} value={loc} onChange={(e) => setLoc(e.target.value)}><option value="">All locations</option>{meta!.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</SelectField>}
          <input aria-label="From" type="date" className={sel} value={from} onChange={(e) => setFrom(e.target.value)} />
          <input aria-label="To" type="date" className={sel} value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      )}
      {rows === null ? <div className="skeleton h-64 rounded-2xl" /> : groups.length === 0 ? (
        <div className={card}><EmptyState icon={HistoryIcon} title="No movements" text={rows.length ? "Nothing matches the search." : "Stock in, out, transfers and counts show here."} /></div>
      ) : (
        <ul className="space-y-3">
          {groups.map((g) => {
            const h = g.head;
            const canUndo = manager && h.kind !== "reversal" && !h.reversedBy && !h.refType;
            const transfer = h.kind === "transfer";
            const shown = transfer ? g.lines.filter((l) => l.qty > 0) : g.lines;
            const where = transfer ? `${g.lines.find((l) => l.qty < 0)?.locationName} → ${g.lines.find((l) => l.qty > 0)?.locationName}` : h.locationName;
            const value = g.lines.reduce((s, l) => s + (transfer ? 0 : l.qty * l.costRate), 0);
            return (
              <li key={h.groupId} className={`${card} ${h.reversedBy ? "opacity-70" : ""}`}>
                <header className="flex flex-wrap items-center gap-2 px-4 pt-3">
                  <Link href={`/inventory/history?group=${h.groupId}`} className="font-semibold tabular-nums hover:underline">#{h.number}</Link><KindChip kind={h.kind} />
                  <span className="text-sm text-muted-foreground mr-auto">{fmtDate(h.date)} · {where}{h.userName ? ` · ${h.userName}` : ""}{h.reversedBy ? " · undone" : ""}</span>
                  {meta?.seesCost && value !== 0 && <span className="text-sm tabular-nums text-muted-foreground">{inr(Math.round(Math.abs(value)))}</span>}
                  <RefLink m={h} />
                  {canUndo && <button className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" onClick={() => undo(g)}><Undo2 className="w-4 h-4" /> Undo</button>}
                </header>
                {h.note && <p className="px-4 text-sm text-muted-foreground">{h.note}</p>}
                <ul className="divide-y mt-2 text-sm">
                  {shown.map((l) => (
                    <li key={l.id} className="flex items-center gap-3 px-4 py-2">
                      <span className="mr-auto min-w-0"><Link href={`/inventory/items/${l.itemId}`} className="block truncate hover:underline">{l.itemName}</Link><TrackText m={l} /></span>
                      <span className={`tabular-nums font-medium ${transfer ? "" : l.qty > 0 ? "text-green-700 dark:text-green-400" : "text-orange-700 dark:text-orange-400"}`}>{transfer ? "" : l.qty > 0 ? "+" : "−"}{qtyText(Math.abs(l.qty))}{l.unit ? ` ${l.unit}` : ""}</span>
                      {!transfer && <span className="text-xs text-muted-foreground tabular-nums w-20 text-right">→ {qtyText(l.balance)}</span>}
                    </li>
                  ))}
                </ul>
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
