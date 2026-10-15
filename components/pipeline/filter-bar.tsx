"use client";

import { Plus, X } from "lucide-react";
import { ConditionRow, newCond } from "@/components/ui/condition-row";
import { useCustomFields } from "@/components/custom-fields/custom-field-input";
import { fieldDefs, matchAll, type Cond, type FieldDef } from "@/lib/lead-fields";
import { Dropdown } from "@/components/ui/dropdown";
import { useTeam } from "@/components/auth/use-team";
import { useCurrentUser } from "@/components/auth/use-current-user";
import type { Lead } from "./pipeline-board";

export type SortKey = "newest" | "oldest" | "value" | "name";
export type Filters = { owner: string; source: string; period: string; sort: SortKey; conds: Cond[] };
export const DEFAULT_FILTERS: Filters = { owner: "all", source: "all", period: "all", sort: "newest", conds: [] };

const SOURCES = [
  { value: "all", label: "All sources" },
  { value: "meta", label: "Meta Ads" },
  { value: "google", label: "Google Ads" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "form", label: "Website form" },
  { value: "manual", label: "Manual" },
];
const PERIODS = [
  { value: "all", label: "Any time" },
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
];
export const SORTS: { value: SortKey; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "value", label: "Highest value" },
  { value: "name", label: "Name A–Z" },
];

export function isFiltered(f: Filters) {
  return f.owner !== "all" || f.source !== "all" || f.period !== "all" || f.conds.length > 0;
}

export function matchesFilters(l: Lead, f: Filters, meId: string | undefined, defs: FieldDef[] = []): boolean {
  if (f.conds.length && !matchAll(l as unknown as Record<string, unknown>, f.conds, defs)) return false;
  if (f.owner === "me" ? l.assignedTo !== meId : f.owner === "none" ? !!l.assignedTo : f.owner !== "all" && l.assignedTo !== f.owner) return false;
  if (f.source !== "all" && l.source !== f.source) return false;
  if (f.period !== "all") {
    const t = new Date(l.createdAt).getTime();
    const start = new Date();
    if (f.period === "today") start.setHours(0, 0, 0, 0);
    else start.setTime(Date.now() - (f.period === "7d" ? 7 : 30) * 86400000);
    if (t < start.getTime()) return false;
  }
  return true;
}

export function FilterBar({ filters, onChange, showSort }: { filters: Filters; onChange: (f: Filters) => void; showSort: boolean }) {
  const team = useTeam();
  const { user } = useCurrentUser();
  const defs = fieldDefs(useCustomFields());
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  const setCond = (i: number, c: Cond) => set({ conds: filters.conds.map((x, xi) => (xi === i ? c : x)) });
  const owners = [
    { value: "all", label: "All owners" },
    { value: "me", label: "My leads" },
    { value: "none", label: "Unassigned" },
    ...team.filter((t) => t.id !== user?.id).map((t) => ({ value: t.id, label: t.name })),
  ];
  return (
    <div className="border-b bg-card/60 px-3 md:px-6 py-2 shrink-0 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-36"><Dropdown size="sm" aria-label="Owner" value={filters.owner} onChange={(v) => set({ owner: v })} options={owners} menuWidth="content" /></div>
        <div className="w-36"><Dropdown size="sm" aria-label="Source" value={filters.source} onChange={(v) => set({ source: v })} options={SOURCES} menuWidth="content" /></div>
        <div className="w-36"><Dropdown size="sm" aria-label="Added" value={filters.period} onChange={(v) => set({ period: v })} options={PERIODS} menuWidth="content" /></div>
        {showSort && (
          <div className="w-36"><Dropdown size="sm" aria-label="Sort" value={filters.sort} onChange={(v) => set({ sort: v as SortKey })} options={SORTS} menuWidth="content" /></div>
        )}
        <button onClick={() => set({ conds: [...filters.conds, newCond(defs, "utmCampaign")] })} className="inline-flex items-center gap-1 text-xs px-2.5 h-8 rounded-md border hover:bg-muted">
          <Plus className="w-3 h-3" /> Add filter
        </button>
        {isFiltered(filters) && (
          <button onClick={() => onChange({ ...DEFAULT_FILTERS, sort: filters.sort })} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded-md hover:bg-muted">
            <X className="w-3 h-3" /> Clear filters
          </button>
        )}
      </div>
      {filters.conds.map((c, i) => (
        <ConditionRow key={i} defs={defs} cond={c} onChange={(nc) => setCond(i, nc)} onRemove={() => set({ conds: filters.conds.filter((_, xi) => xi !== i) })} />
      ))}
    </div>
  );
}
