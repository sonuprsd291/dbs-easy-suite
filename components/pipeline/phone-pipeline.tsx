"use client";

/** The pipeline on a phone: stages as chips you swipe across, the chosen stage's leads as a list. Press and hold a lead to move it. */
import { useEffect, useMemo, useRef, useState } from "react";
import { SlidersHorizontal, Plus, Check } from "lucide-react";
import Link from "next/link";
import { w } from "@/lib/words";
import { LeadCardView } from "./lead-card";
import { sortLeads } from "./pipeline-column";
import { FilterBar, isFiltered, type Filters } from "./filter-bar";
import type { Lead, Stage } from "./pipeline-board";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { ChipRow, PhoneHeader, PhoneIconButton, PhoneSearch, PhoneSheet } from "@/components/mobile/ui";

const money = (n: number) => (n >= 100000 ? `₹${(n / 100000).toFixed(1)}L` : `₹${n.toLocaleString("en-IN")}`);

export function PhonePipeline({ stages, loading, search, onSearch, filters, onFilters, onOpen, onMove }: {
  stages: Stage[]; loading: boolean; search: string; onSearch: (v: string) => void;
  filters: Filters; onFilters: (f: Filters) => void; onOpen: (l: Lead) => void; onMove: (leadId: string, stageId: string) => void;
}) {
  const [stageId, setStageId] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [moving, setMoving] = useState<Lead | null>(null);
  useEffect(() => { try { const v = localStorage.getItem("crm-phone-stage"); if (v) setStageId(v); } catch { /* ignore */ } }, []);
  const current = stages.find((s) => s.id === stageId) ?? stages[0];
  const pick = (id: string) => { setStageId(id); try { localStorage.setItem("crm-phone-stage", id); } catch { /* ignore */ } };

  const q = search.trim().toLowerCase();
  const match = (l: Lead) => !q || l.name.toLowerCase().includes(q) || (l.company ?? "").toLowerCase().includes(q) || (l.phone ?? "").replace(/\D/g, "").includes(q.replace(/\D/g, "") || "\u0000");
  // Searching looks across every stage, so you don't have to know where a lead is
  const leads = useMemo(() => {
    if (q) return stages.flatMap((s) => s.leads.filter(match).map((l) => ({ l, s })));
    return current ? sortLeads(current.leads, filters.sort).map((l) => ({ l, s: current })) : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stages, current, q, filters.sort]);
  const value = leads.reduce((t, x) => t + (x.l.value || 0), 0);
  usePhoneAction({ label: w("New lead"), icon: Plus, href: `/crm/leads/new${current ? `?stage=${encodeURIComponent(current.id)}` : ""}` });

  return (
    <div className="flex h-full flex-col bg-background">
      <PhoneHeader title="Pipeline" actions={<PhoneIconButton label="Filters and sort" onClick={() => setShowFilters((v) => !v)} dot={isFiltered(filters)}><SlidersHorizontal className="w-[18px] h-[18px]" /></PhoneIconButton>}>
        <PhoneSearch value={search} onChange={onSearch} label={w("Search leads")} placeholder="Search name, phone or company" />
        {!q && stages.length > 0 && current && (
          <ChipRow label="Stage" value={current.id} onChange={pick} items={stages.map((s) => ({ id: s.id, label: s.name, count: s.leads.length, color: s.color }))} />
        )}
      </PhoneHeader>
      {showFilters && <div className="phone-filters border-y bg-card"><FilterBar filters={filters} onChange={onFilters} showSort /></div>}

      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
        <div className="flex items-center justify-between px-1 pb-2 text-[13px] text-muted-foreground">
          <span>{q ? `${leads.length} found in all stages` : `${leads.length} ${leads.length === 1 ? w("lead") : w("leads")}`} · <b className="font-semibold text-foreground">{money(value)}</b></span>
          {!q && <span className="text-xs">Hold a card to move it</span>}
        </div>
        {loading ? (
          <div className="space-y-2.5">{[0, 1, 2, 3].map((i) => <div key={i} className="phone-card h-28 animate-pulse" />)}</div>
        ) : leads.length === 0 ? (
          <div className="phone-card flex flex-col items-center gap-3 px-6 py-10 text-center">
            <p className="text-sm text-muted-foreground">{q ? "No one matches that search." : `No ${w("leads")} in ${current?.name ?? "this stage"} yet.`}</p>
            {!q && <Link href={`/crm/leads/new${current ? `?stage=${encodeURIComponent(current.id)}` : ""}`} className="m-press inline-flex h-10 items-center gap-1.5 rounded-full bg-indigo-600 px-4 text-sm font-semibold text-white"><Plus className="w-4 h-4" /> {w("Add lead")}</Link>}
          </div>
        ) : (
          <ul className="space-y-2.5">
            {leads.map(({ l, s }) => (
              <li key={l.id}>
                <HoldCard onTap={() => onOpen(l)} onHold={() => setMoving(l)} label={`${l.name}. Tap to open, press and hold to move.`}>
                  {q && <div className="flex items-center gap-1.5 px-3 pt-2 text-[11px] font-semibold text-muted-foreground"><span className="size-1.5 rounded-full" style={{ backgroundColor: s.color }} />{s.name}</div>}
                  <LeadCardView lead={l} />
                </HoldCard>
              </li>
            ))}
          </ul>
        )}
      </div>

      {moving && (
        <PhoneSheet title={`Move ${moving.name}`} onClose={() => setMoving(null)}>
          <div className="m-list mb-2">
            {stages.map((s) => (
              <button key={s.id} type="button" className="m-row w-full text-left" onClick={() => { onMove(moving.id, s.id); setMoving(null); }}>
                <span className="size-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                <span className="flex-1">{s.name}</span>
                {s.id === moving.stageId && <Check className="w-4 h-4 text-indigo-600" />}
              </button>
            ))}
          </div>
        </PhoneSheet>
      )}
    </div>
  );
}

/** Tap opens; press and hold (or right-click) opens the move sheet. Links inside (call, WhatsApp) still work. */
function HoldCard({ onTap, onHold, label, children }: { onTap: () => void; onHold: () => void; label: string; children: React.ReactNode }) {
  const timer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const start = () => { held.current = false; timer.current = window.setTimeout(() => { held.current = true; try { navigator.vibrate?.(15); } catch { /* no vibration */ } onHold(); }, 450); };
  const stop = () => window.clearTimeout(timer.current);
  return (
    <div role="link" tabIndex={0} aria-label={label}
      onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onPointerMove={(e) => { if (Math.abs(e.movementY) > 2) stop(); }}
      onContextMenu={(e) => { e.preventDefault(); stop(); if (!held.current) onHold(); held.current = true; }}
      onClick={(e) => { if (held.current) { held.current = false; return; } if ((e.target as HTMLElement).closest("a,button")) return; onTap(); }}
      onKeyDown={(e) => { if (e.key === "Enter") onTap(); if (e.key === " " || e.key === "m") { e.preventDefault(); onHold(); } }}
      className="phone-card m-press select-none overflow-hidden [-webkit-touch-callout:none] [&>div]:border-0 [&>div]:shadow-none [&>div]:rounded-none">
      {children}
    </div>
  );
}
