"use client";

import { w } from "@/lib/words";
import { RowsSkeleton } from "@/components/ui/skeletons";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link2, Search, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { InboxLead } from "./chat-utils";
import { inSelectList } from "@/components/ui/select-field";

const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/** Pick the lead this chat belongs to. Leads with a matching phone number are suggested first. */
export function LinkLeadMenu({ phone, onPick }: { phone: string; onPick: (leadId: string) => Promise<void> | void }) {
  const [open, setOpen] = useState(false);
  const [leads, setLeads] = useState<InboxLead[] | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQ("");
    fetch("/api/pipeline", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : []))
      .then((stages: { leads: InboxLead[] }[]) => setLeads(Array.isArray(stages) ? stages.flatMap((s) => s.leads ?? []) : []))
      .catch(() => setLeads([]));
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !inSelectList(e.target)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const { suggested, rest } = useMemo(() => {
    const tail = digits(phone).slice(-10);
    const needle = q.trim().toLowerCase();
    const match = (l: InboxLead) =>
      !needle || [l.name, l.company, l.phone].some((v) => (v ?? "").toLowerCase().includes(needle));
    const all = (leads ?? []).filter(match);
    const isSame = (l: InboxLead) => !!tail && digits(l.phone).slice(-10) === tail;
    return { suggested: all.filter(isSame), rest: all.filter((l) => !isSame(l)).slice(0, 30) };
  }, [leads, q, phone]);

  async function pick(id: string) {
    setBusy(true);
    try { await onPick(id); setOpen(false); } finally { setBusy(false); }
  }

  const Row = ({ l }: { l: InboxLead }) => (
    <button onClick={() => pick(l.id)} disabled={busy}
      className="w-full text-left px-2.5 py-2 rounded-md hover:bg-accent disabled:opacity-50">
      <div className="text-sm font-medium truncate">{l.name}</div>
      <div className="text-xs text-muted-foreground truncate">{[l.company, l.phone].filter(Boolean).join(" · ") || "No details"}</div>
    </button>
  );

  return (
    <div className="relative" ref={ref}>
      <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setOpen((o) => !o)}>
        <Link2 className="w-3.5 h-3.5" /> Link lead
      </Button>
      {open && (
        <div className="pop-in origin-top-right absolute right-0 top-full mt-1 w-72 rounded-xl border bg-popover shadow-xl z-30 p-2">
          <div className="relative mb-2">
            <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={w("Search leads…")}
              className="w-full h-9 pl-8 pr-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>
          <div className="max-h-64 overflow-y-auto">
            {leads === null ? (
              <div className="p-2"><RowsSkeleton rows={3} /></div>
            ) : suggested.length + rest.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">{w("No leads found")}</p>
            ) : (
              <>
                {suggested.length > 0 && (
                  <>
                    <p className="px-2.5 pt-1 pb-0.5 text-[11px] uppercase tracking-wide text-muted-foreground">Same phone number</p>
                    {suggested.map((l) => <Row key={l.id} l={l} />)}
                  </>
                )}
                {rest.length > 0 && (
                  <>
                    {suggested.length > 0 && <p className="px-2.5 pt-2 pb-0.5 text-[11px] uppercase tracking-wide text-muted-foreground">{w("Other leads")}</p>}
                    {rest.map((l) => <Row key={l.id} l={l} />)}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
