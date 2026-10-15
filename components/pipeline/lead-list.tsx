"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, MessageSquare, Phone } from "lucide-react";
import { Dropdown } from "@/components/ui/dropdown";
import type { Lead, Stage } from "./pipeline-board";
import { useTeam } from "@/components/auth/use-team";
import { SOURCE_COLORS, SOURCE_LABELS, formatValue } from "./lead-card";

type Row = Lead & { stageName: string; stageColor: string; stagePos: number; utmCampaign?: string | null };
type SortKey = "name" | "stage" | "value" | "source" | "campaign" | "createdAt" | "owner";

const COLUMNS: { key: SortKey | null; label: string; className?: string }[] = [
  { key: "name", label: "Lead" },
  { key: "stage", label: "Stage" },
  { key: "value", label: "Value", className: "text-right" },
  { key: "source", label: "Source" },
  { key: "owner", label: "Owner" },
  { key: null, label: "Contact" },
  { key: "campaign", label: "Campaign" },
  { key: "createdAt", label: "Added" },
];

interface Props {
  stages: Stage[];
  search: string;
  onOpenLead: (lead: Lead) => void;
  onMoveLead: (leadId: string, stageId: string) => void;
}

export function LeadList({ stages, search, onOpenLead, onMoveLead }: Props) {
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [limit, setLimit] = useState(50);
  const team = useTeam();
  const ownerName = (id?: string) => team.find((t) => t.id === id)?.name ?? "";
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "createdAt", dir: -1 });

  const rows = useMemo<Row[]>(() => {
    const q = search.trim().toLowerCase();
    const all = stages.flatMap((s, i) =>
      s.leads.map((l) => ({ ...l, stageName: s.name, stageColor: s.color, stagePos: i }) as Row)
    );
    const filtered = all.filter(
      (r) =>
        (stageFilter === "all" || r.stageId === stageFilter) &&
        (!q ||
          [r.name, r.company, r.email, r.phone, r.utmCampaign].some((v) => (v ?? "").toString().toLowerCase().includes(q)))
    );
    const val = (r: Row): string | number => {
      switch (sort.key) {
        case "name": return r.name.toLowerCase();
        case "stage": return r.stagePos;
        case "value": return r.value;
        case "source": return r.source;
        case "owner": return ownerName(r.assignedTo).toLowerCase() || "\uffff";
        case "campaign": return (r.utmCampaign ?? "").toLowerCase();
        case "createdAt": return r.createdAt;
      }
    };
    return filtered.sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * sort.dir);
  }, [stages, search, stageFilter, sort, team]);

  const counts = useMemo(() => Object.fromEntries(stages.map((s) => [s.id, s.leads.length])), [stages]);
  const total = stages.reduce((n, s) => n + s.leads.length, 0);
  const shownValue = rows.filter((r) => stages.find((s) => s.id === r.stageId)?.type !== "lost").reduce((n, r) => n + r.value, 0);

  function toggleSort(key: SortKey) {
    setSort((s) => (s.key === key ? { key, dir: (s.dir * -1) as 1 | -1 } : { key, dir: key === "name" || key === "stage" ? 1 : -1 }));
  }

  return (
    <div className="h-full flex flex-col gap-3 min-h-0">
      {/* Stage filter */}
      <div className="flex flex-wrap items-center gap-1.5">
        <FilterChip active={stageFilter === "all"} onClick={() => setStageFilter("all")} label="All" count={total} />
        {stages.map((s) => (
          <FilterChip key={s.id} active={stageFilter === s.id} onClick={() => setStageFilter(s.id)} label={s.name} count={counts[s.id]} color={s.color} />
        ))}
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {rows.length} shown · {formatValue(shownValue)} total value (excl. lost)
        </span>
      </div>

      <div className="flex-1 min-h-0 overflow-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-card">
            <tr className="border-b text-left text-muted-foreground">
              {COLUMNS.map((c) => (
                <th key={c.label} className={`px-3 py-2.5 font-medium whitespace-nowrap ${c.className ?? ""}`}>
                  {c.key ? (
                    <button onClick={() => toggleSort(c.key!)} className="inline-flex items-center gap-1 hover:text-foreground">
                      {c.label}
                      {sort.key === c.key ? (sort.dir === 1 ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-40" />}
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={COLUMNS.length} className="px-3 py-10 text-center text-muted-foreground">No leads match.</td></tr>
            )}
            {rows.slice(0, limit).map((r) => {
              const digits = (r.phone || "").replace(/\D/g, "");
              return (
                <tr key={r.id} onClick={() => onOpenLead(r)} className="border-b last:border-0 hover:bg-muted/50 cursor-pointer">
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded-full bg-indigo-100 dark:bg-indigo-900 flex items-center justify-center shrink-0">
                        <span className="text-indigo-700 dark:text-indigo-300 text-xs font-semibold">{r.name.charAt(0).toUpperCase()}</span>
                      </div>
                      <div className="min-w-0">
                        <div className="font-medium truncate max-w-56">{r.name}</div>
                        {r.company && <div className="text-xs text-muted-foreground truncate max-w-56">{r.company}</div>}
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <div className="w-36">
                      <Dropdown
                        size="sm"
                        aria-label={`Stage for ${r.name}`}
                        value={r.stageId}
                        onChange={(v) => onMoveLead(r.id, v)}
                        options={stages.map((st) => ({ value: st.id, label: st.name, color: st.color }))}
                        menuWidth="content"
                      />
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-medium tabular-nums whitespace-nowrap">{formatValue(r.value)}</td>
                  <td className="px-3 py-2.5">
                    <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded-full ${SOURCE_COLORS[r.source] ?? SOURCE_COLORS.manual}`}>
                      {SOURCE_LABELS[r.source] ?? r.source}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                    {ownerName(r.assignedTo) || <span className="text-amber-600 dark:text-amber-400">Unassigned</span>}
                  </td>
                  <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center gap-2 min-w-0">
                      {digits && (
                        <>
                          <a href={`tel:${r.phone}`} title={`Call ${r.phone}`} className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"><Phone className="w-3.5 h-3.5" /></a>
                          <a href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer" title="WhatsApp" className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-green-600"><MessageSquare className="w-3.5 h-3.5" /></a>
                        </>
                      )}
                      <span className="text-xs text-muted-foreground truncate max-w-48">{r.email || r.phone || "—"}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground truncate max-w-44">{r.utmCampaign || "—"}</td>
                  <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap tabular-nums">
                    {new Date(r.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit" })}
                  </td>
                </tr>
              );
            })}
            {rows.length > limit && (
              <tr><td colSpan={COLUMNS.length} className="px-3 py-3 text-center">
                <button onClick={() => setLimit((n) => n + 50)} className="text-sm text-indigo-600 dark:text-indigo-400 hover:underline">
                  Show 50 more · {rows.length - limit} hidden
                </button>
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FilterChip({ active, onClick, label, count, color }: { active: boolean; onClick: () => void; label: string; count: number; color?: string }) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs border transition-colors ${
        active ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-muted text-muted-foreground"
      }`}
    >
      {color && <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color }} />}
      {label}
      <span className={`tabular-nums ${active ? "opacity-70" : ""}`}>{count}</span>
    </button>
  );
}
