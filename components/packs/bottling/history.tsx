"use client";

import { useEffect, useState } from "react";
import { History as HistoryIcon } from "lucide-react";
import { api, fmtDate, type Meta } from "./shared";

type Kind = "grn" | "run" | "dispatch" | "order";
type Change = { id: string; at: string; by: string; changes: { field: string; from: string; to: string }[] };

/** How many times each entry was edited (Admin only; empty for everyone else) */
export function useEditCounts(meta: Meta | null, type: Kind, key: unknown) {
  const [c, setC] = useState<Record<string, number>>({});
  useEffect(() => { if (meta?.role === "owner") void api<{ counts: Record<string, number> }>(`/api/bottling/changes?type=${type}`).then((r) => r.ok && setC(r.data.counts)); }, [meta?.role, type, key]);
  return c;
}

/** "Edited n×" on an entry; opens who changed what, old → new (Admin only) */
export function EditHistory({ meta, type, id, count }: { meta: Meta; type: Kind; id: string; count?: number }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Change[] | null>(null);
  useEffect(() => { if (open) void api<{ changes: Change[] }>(`/api/bottling/changes?type=${type}&id=${id}`).then((r) => r.ok && setRows(r.data.changes)); }, [open, type, id, count]);
  if (meta.role !== "owner" || !count) return null;
  return (
    <div className="mt-2">
      <button type="button" onClick={() => setOpen(!open)} className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300 hover:underline"><HistoryIcon className="w-3.5 h-3.5" /> Edited {count}× · {open ? "hide" : "see"} changes</button>
      {open && (rows === null ? <p className="text-xs text-muted-foreground mt-1">Loading…</p> : (
        <ul className="mt-1.5 space-y-1.5 text-xs border-l-2 border-amber-400/60 pl-3">
          {rows.map((c) => (
            <li key={c.id}>
              <p className="text-muted-foreground">{fmtDate(c.at.slice(0, 10))} {new Date(c.at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })} · {c.by}</p>
              {c.changes.map((x, i) => <p key={i}><span className="font-medium">{x.field}:</span> <span className="line-through text-muted-foreground">{x.from}</span> → {x.to}</p>)}
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}
