"use client";

import { w } from "@/lib/words";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarRange, ListFilter, Plus, X } from "lucide-react";
import { ConditionRow, newCond } from "@/components/ui/condition-row";
import { useCustomFields } from "@/components/custom-fields/custom-field-input";
import { fieldDefs, matchAll, type Cond, type FieldDef } from "@/lib/lead-fields";
import { Dropdown } from "@/components/ui/dropdown";
import { useTeam } from "@/components/auth/use-team";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { customDateBounds, formatPipelineRange, matchesPipelineDate, pipelineDateBounds, type PipelineDateRange } from "@/lib/pipeline-date-range";
import type { Lead } from "./pipeline-board";

export type SortKey = "newest" | "oldest" | "value" | "name";
export type Filters = { owner: string; branch?: string; source: string; period: string; dateRange: PipelineDateRange | null; sort: SortKey; conds: Cond[] };
export const DEFAULT_FILTERS: Filters = { owner: "all", branch: "all", source: "all", period: "all", dateRange: null, sort: "newest", conds: [] };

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
  { value: "custom", label: "Custom range…" },
];
export const SORTS: { value: SortKey; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "value", label: "Highest value" },
  { value: "name", label: "Name A–Z" },
];

export function isFiltered(f: Filters) {
  return f.owner !== "all" || (f.branch ?? "all") !== "all" || f.source !== "all" || f.period !== "all" || f.conds.length > 0;
}

export function matchesFilters(l: Lead, f: Filters, meId: string | undefined, defs: FieldDef[] = [], dates = pipelineDateBounds(f.period, f.dateRange)): boolean {
  if (f.conds.length && !matchAll(l as unknown as Record<string, unknown>, f.conds, defs)) return false;
  if (f.owner === "me" ? l.assignedTo !== meId : f.owner === "none" ? !!l.assignedTo : f.owner !== "all" && l.assignedTo !== f.owner) return false;
  if (f.source !== "all" && l.source !== f.source) return false;
  const br = f.branch ?? "all";
  if (br !== "all" && (br === "none" ? !!l.branchId : l.branchId !== br)) return false;
  return matchesPipelineDate(l.createdAt, dates);
}

function DateRangeFields({ range, onChange, onApply, onCancel }: {
  range: PipelineDateRange;
  onChange: (range: PipelineDateRange) => void;
  onApply: () => void;
  onCancel: () => void;
}) {
  const valid = !!customDateBounds(range);
  const reversed = !!range.from && !!range.to && range.from > range.to;
  return (
    <form className="rounded-lg border bg-background p-3" onSubmit={event => { event.preventDefault(); if (valid) onApply(); }}>
      <fieldset className="grid gap-2 sm:flex sm:flex-wrap sm:items-end">
        <legend className="mb-2 flex items-center gap-1.5 text-sm font-medium"><CalendarRange aria-hidden className="size-4" /> {w("Lead added between")}</legend>
        <div className="grid grid-cols-2 gap-2">
          <label className="min-w-0 space-y-1 text-xs font-medium">
            <span>Start date</span>
            <input type="date" value={range.from} required onChange={event => onChange({ ...range, from: event.target.value })}
              className="block min-h-10 w-full min-w-0 rounded-md border bg-background px-2 text-sm" />
          </label>
          <label className="min-w-0 space-y-1 text-xs font-medium">
            <span>End date</span>
            <input type="date" value={range.to} required onChange={event => onChange({ ...range, to: event.target.value })}
              className="block min-h-10 w-full min-w-0 rounded-md border bg-background px-2 text-sm" />
          </label>
        </div>
        <div className="flex gap-2">
          <button type="submit" disabled={!valid} className="min-h-10 rounded-md bg-indigo-600 px-3 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">Apply range</button>
          <button type="button" onClick={onCancel} className="min-h-10 rounded-md border px-3 text-sm hover:bg-muted">Cancel</button>
        </div>
      </fieldset>
      {reversed && <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-300">The end date must be on or after the start date.</p>}
    </form>
  );
}

export function FilterBar({ filters, onChange, showSort }: { filters: Filters; onChange: (f: Filters) => void; showSort: boolean }) {
  const team = useTeam();
  const { user } = useCurrentUser();
  const defs = fieldDefs(useCustomFields());
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  // Branch filter, only when the business has branches
  const [branchOpts, setBranchOpts] = useState<{ value: string; label: string }[]>([]);
  useEffect(() => {
    fetch("/api/branches").then((r) => (r.ok ? r.json() : { branches: [] })).then((d: { branches: { id: string; name: string }[] }) => {
      if (d.branches?.length) setBranchOpts([{ value: "all", label: "All branches" }, ...d.branches.map((b) => ({ value: b.id, label: b.name })), { value: "none", label: "No branch" }]);
    }).catch(() => {});
  }, []);
  const setCond = (i: number, c: Cond) => set({ conds: filters.conds.map((x, xi) => (xi === i ? c : x)) });
  const owners = [
    { value: "all", label: "All owners" },
    { value: "me", label: w("My leads") },
    { value: "none", label: "Unassigned" },
    ...team.filter((t) => t.id !== user?.id).map((t) => ({ value: t.id, label: t.name })),
  ];
  const [open, setOpen] = useState(false);
  const [draftRange, setDraftRange] = useState<PipelineDateRange | null>(null);
  const activeCount = ((filters.branch ?? "all") !== "all" ? 1 : 0) + (filters.owner !== "all" ? 1 : 0) + (filters.source !== "all" ? 1 : 0) + (filters.period !== "all" ? 1 : 0) + filters.conds.length;
  const clear = () => { setDraftRange(null); onChange({ ...DEFAULT_FILTERS, sort: filters.sort }); };
  const close = () => { setDraftRange(null); setOpen(false); };
  const editRange = () => setDraftRange(filters.dateRange ?? { from: "", to: "" });
  const changePeriod = (period: string) => {
    if (period === "custom") { editRange(); return; }
    setDraftRange(null);
    set({ period, dateRange: null });
  };
  const applyRange = () => {
    if (!draftRange || !customDateBounds(draftRange)) return;
    set({ period: "custom", dateRange: draftRange });
    setDraftRange(null);
  };
  const applied = filters.period === "custom" && filters.dateRange ? formatPipelineRange(filters.dateRange) : "";
  const rangeEditor = draftRange ? <DateRangeFields range={draftRange} onChange={setDraftRange} onApply={applyRange} onCancel={() => setDraftRange(null)} /> : null;
  const rangeSummary = applied && !draftRange ? (
    <button type="button" onClick={editRange} aria-label={`Edit date range, ${applied}`} className="inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium hover:bg-muted">
      <CalendarRange aria-hidden className="size-3.5" /> {applied}
    </button>
  ) : null;
  return (
    <>
    {/* Phone: one compact row, full controls open in a bottom sheet */}
    <div className="md:hidden border-b bg-card/60 px-3 py-2 shrink-0 flex items-center gap-2">
      <button onClick={() => setOpen(true)} className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-md border text-sm font-medium ${activeCount ? "border-indigo-500 text-indigo-600 dark:text-indigo-400 bg-indigo-500/10" : "hover:bg-muted"}`}>
        <ListFilter className="w-4 h-4" /> Filters
        {activeCount > 0 && <span className="min-w-5 h-5 px-1 rounded-full bg-indigo-600 text-white text-xs flex items-center justify-center">{activeCount}</span>}
      </button>
      {showSort && <div className="flex-1 min-w-0"><Dropdown aria-label="Sort" value={filters.sort} onChange={(v) => set({ sort: v as SortKey })} options={SORTS} menuWidth="content" /></div>}
      {activeCount > 0 && <button onClick={clear} aria-label="Clear filters" className="p-2 rounded-md text-muted-foreground hover:bg-muted"><X className="w-4 h-4" /></button>}
    </div>
    {open && createPortal(
      <div className="md:hidden fixed inset-0 z-50 flex items-end" role="dialog" aria-modal="true" aria-label="Filters">
        <div className="absolute inset-0 bg-black/50" onClick={close} />
        <div className="sheet-up relative w-full max-h-[85dvh] sm:max-h-[80dvh] overflow-y-auto overscroll-contain rounded-t-2xl border-t bg-popover text-popover-foreground shadow-2xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Filters</h2>
            <button onClick={close} aria-label="Close" className="p-1.5 rounded hover:bg-muted"><X className="w-4 h-4" /></button>
          </div>
          {([...(branchOpts.length ? [["Branch", "branch", branchOpts] as const] : []), ["Owner", "owner", owners] as const, ["Source", "source", SOURCES] as const] as const).map(([label, key, opts]) => (
            <div key={key} className="space-y-1.5">
              <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</div>
              <Dropdown aria-label={label} value={filters[key] ?? "all"} onChange={(v) => set({ [key]: v })} options={opts} menuWidth="content" />
            </div>
          ))}
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Added</div>
            <Dropdown aria-label="Added" value={draftRange ? "custom" : filters.period} onChange={changePeriod} options={PERIODS} menuWidth="content" />
            {rangeSummary}
          </div>
          {rangeEditor}
          <div className="space-y-2">
            <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Custom conditions</div>
            {filters.conds.map((c, i) => (
              <ConditionRow key={i} defs={defs} cond={c} onChange={(nc) => setCond(i, nc)} onRemove={() => set({ conds: filters.conds.filter((_, xi) => xi !== i) })} />
            ))}
            <button onClick={() => set({ conds: [...filters.conds, newCond(defs, "utmCampaign")] })} className="inline-flex items-center gap-1.5 text-sm px-3 h-9 rounded-md border hover:bg-muted">
              <Plus className="w-4 h-4" /> Add condition
            </button>
          </div>
          <div className="flex gap-2 pt-1">
            <button onClick={clear} disabled={!activeCount} className="flex-1 h-10 rounded-md border text-sm font-medium disabled:opacity-40">Clear all</button>
            <button onClick={() => { if (draftRange) applyRange(); setOpen(false); }} disabled={!!draftRange && !customDateBounds(draftRange)} className="disabled:opacity-50 flex-1 h-10 rounded-md bg-indigo-600 text-white text-sm font-medium">Done</button>
          </div>
        </div>
      </div>, document.body
    )}
    <div className="hidden md:block border-b bg-card/60 px-6 py-2 shrink-0 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {branchOpts.length > 0 && <div className="w-36"><Dropdown size="sm" aria-label="Branch" value={filters.branch ?? "all"} onChange={(v) => set({ branch: v })} options={branchOpts} menuWidth="content" /></div>}
        <div className="w-36"><Dropdown size="sm" aria-label="Owner" value={filters.owner} onChange={(v) => set({ owner: v })} options={owners} menuWidth="content" /></div>
        <div className="w-36"><Dropdown size="sm" aria-label="Source" value={filters.source} onChange={(v) => set({ source: v })} options={SOURCES} menuWidth="content" /></div>
        <div className="w-36"><Dropdown size="sm" aria-label="Added" value={draftRange ? "custom" : filters.period} onChange={changePeriod} options={PERIODS} menuWidth="content" /></div>
        {rangeSummary}
        {showSort && (
          <div className="w-36"><Dropdown size="sm" aria-label="Sort" value={filters.sort} onChange={(v) => set({ sort: v as SortKey })} options={SORTS} menuWidth="content" /></div>
        )}
        <button onClick={() => set({ conds: [...filters.conds, newCond(defs, "utmCampaign")] })} className="inline-flex items-center gap-1 text-xs px-2.5 h-8 rounded-md border hover:bg-muted">
          <Plus className="w-3 h-3" /> Add filter
        </button>
        {isFiltered(filters) && (
          <button onClick={clear} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded-md hover:bg-muted">
            <X className="w-3 h-3" /> Clear filters
          </button>
        )}
      </div>
      {rangeEditor}
      {filters.conds.map((c, i) => (
        <ConditionRow key={i} defs={defs} cond={c} onChange={(nc) => setCond(i, nc)} onRemove={() => set({ conds: filters.conds.filter((_, xi) => xi !== i) })} />
      ))}
    </div>
    </>
  );
}
