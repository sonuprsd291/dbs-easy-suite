"use client";

import { w } from "@/lib/words";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, MessageSquare, Phone, Plus, Trash2, X } from "lucide-react";
import { Dropdown } from "@/components/ui/dropdown";
import { useTeam } from "@/components/auth/use-team";
import { useCustomFields } from "@/components/custom-fields/custom-field-input";
import { fieldDefs, getValue, type FieldDef } from "@/lib/lead-fields";
import type { Lead, Stage } from "./pipeline-board";
import { SOURCE_COLORS, SOURCE_LABELS, formatValue } from "./lead-card";
import { inSelectList } from "@/components/ui/select-field";
import { coOwnerIds, useBranches } from "./use-branches";

type Row = Lead & Record<string, unknown> & { stageName: string; stageColor: string; stagePos: number };

/** Columns that aren't plain lead fields. "name" is always shown first. */
const SPECIAL: FieldDef[] = [
  { key: "stage", label: "Stage", type: "text" },
  { key: "owner", label: "Owner", type: "text" },
  { key: "contact", label: "Contact", type: "text" },
];
/** Only offered when the business has branches */
const BRANCH_COL: FieldDef = { key: "branch", label: "Branch", type: "text" };
const DEFAULT_COLS = ["stage", "value", "source", "owner", "contact", "utmCampaign", "createdAt", "updatedAt"];
const COLS_KEY = "crm-list-columns";

interface Props {
  stages: Stage[];
  search: string;
  onOpenLead: (lead: Lead) => void;
  onMoveLead: (leadId: string, stageId: string) => void;
  /** Called after a bulk change so the board can reload. */
  onChanged: () => void;
  isAdmin: boolean;
}

export function LeadList({ stages, search, onOpenLead, onMoveLead, onChanged, isAdmin }: Props) {
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [limit, setLimit] = useState(50);
  const team = useTeam();
  const ownerName = (id?: string) => team.find((t) => t.id === id)?.name ?? "";
  const branches = useBranches();
  const branchName = (id?: string | null) => (id ? branches.find((b) => b.id === id)?.name ?? "" : "");
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: "createdAt", dir: -1 });
  const customDefs = useCustomFields(true);
  const catalog = useMemo<FieldDef[]>(() => {
    const f = fieldDefs(customDefs).filter((d) => d.key !== "name");
    const special = branches.length ? [...SPECIAL, BRANCH_COL] : SPECIAL;
    return [...special, ...f.filter((d) => !special.some((s) => s.key === d.key))];
  }, [customDefs, branches.length]);
  const defOf = (key: string) => catalog.find((d) => d.key === key);

  const [cols, setCols] = useState<string[]>(DEFAULT_COLS);
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(COLS_KEY) || "null");
      if (Array.isArray(raw)) {
        // "Last updated" is new: add it once to a saved column choice
        if (!raw.includes("updatedAt") && !localStorage.getItem(`${COLS_KEY}.updatedAt`)) { raw.push("updatedAt"); localStorage.setItem(COLS_KEY, JSON.stringify(raw)); }
        localStorage.setItem(`${COLS_KEY}.updatedAt`, "1");
        setCols(raw);
      }
    } catch {}
  }, []);
  function saveCols(next: string[]) {
    setCols(next);
    try { localStorage.setItem(COLS_KEY, JSON.stringify(next)); } catch {}
  }
  // Drop columns whose custom field was deleted (only once definitions have loaded)
  const shownCols = cols.filter((k) => defOf(k) || (!k.startsWith("custom.") && catalog.length === 0));

  const sortVal = (r: Row, key: string): string | number => {
    switch (key) {
      case "name": return r.name.toLowerCase();
      case "stage": return r.stagePos;
      case "owner": return ownerName(r.assignedTo).toLowerCase() || "￿";
      case "branch": return branchName(r.branchId).toLowerCase() || "￿";
      case "contact": return (r.email || r.phone || "").toLowerCase();
      case "value": return r.value;
    }
    const d = defOf(key);
    const v = getValue(r, key);
    if (d?.type === "number") return v === "" ? -Infinity : Number(v);
    return d?.type === "date" ? v : v.toLowerCase();
  };

  const rows = useMemo<Row[]>(() => {
    const q = search.trim().toLowerCase();
    const all = stages.flatMap((s, i) => s.leads.map((l) => ({ ...l, stageName: s.name, stageColor: s.color, stagePos: i }) as Row));
    const filtered = all.filter(
      (r) =>
        (stageFilter === "all" || r.stageId === stageFilter) &&
        (!q || [r.name, r.company, r.email, r.phone, r.utmCampaign].some((v) => (v ?? "").toString().toLowerCase().includes(q)))
    );
    return filtered.sort((a, b) => {
      const x = sortVal(a, sort.key), y = sortVal(b, sort.key);
      return (x > y ? 1 : x < y ? -1 : 0) * sort.dir;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stages, search, stageFilter, sort, team, catalog]);

  // ── bulk selection ──
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [bulkError, setBulkError] = useState("");
  // Selection only ever holds leads that still exist in the current view
  const visibleIds = useMemo(() => new Set(rows.map((r) => r.id)), [rows]);
  const picked = [...selected].filter((id) => visibleIds.has(id));
  const pageRows = rows.slice(0, limit);
  const allOnPage = pageRows.length > 0 && pageRows.every((r) => selected.has(r.id));
  const toggleOne = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setSelected((s) => { const n = new Set(s); if (allOnPage) pageRows.forEach((r) => n.delete(r.id)); else pageRows.forEach((r) => n.add(r.id)); return n; });
  const clearSel = () => { setSelected(new Set()); setConfirmDel(false); setBulkError(""); };

  async function bulk(payload: Record<string, unknown>) {
    setBusy(true); setBulkError("");
    const res = await fetch("/api/leads/bulk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: picked, ...payload }) }).catch(() => null);
    setBusy(false);
    if (!res || !res.ok) {
      const d = res ? await res.json().catch(() => ({})) : {};
      setBulkError(d.error || "Something went wrong. Try again.");
      return;
    }
    clearSel();
    onChanged();
  }

  const counts = useMemo(() => Object.fromEntries(stages.map((s) => [s.id, s.leads.length])), [stages]);
  const total = stages.reduce((n, s) => n + s.leads.length, 0);
  const shownValue = rows.filter((r) => stages.find((s) => s.id === r.stageId)?.type !== "lost").reduce((n, r) => n + r.value, 0);

  function toggleSort(key: string) {
    setSort((s) => (s.key === key ? { key, dir: (s.dir * -1) as 1 | -1 } : { key, dir: key === "name" || key === "stage" ? 1 : -1 }));
  }

  function cell(r: Row, key: string) {
    const digits = (r.phone || "").replace(/\D/g, "");
    switch (key) {
      case "stage":
        return (
          <td key={key} className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
            <div className="w-36">
              <Dropdown size="sm" aria-label={`Stage for ${r.name}`} value={r.stageId} onChange={(v) => onMoveLead(r.id, v)}
                options={stages.map((st) => ({ value: st.id, label: st.name, color: st.color }))} menuWidth="content" />
            </div>
          </td>
        );
      case "value":
        return <td key={key} className="px-3 py-2.5 text-right font-medium tabular-nums whitespace-nowrap">{formatValue(r.value)}</td>;
      case "source":
        return (
          <td key={key} className="px-3 py-2.5">
            <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded-full ${SOURCE_COLORS[r.source] ?? SOURCE_COLORS.manual}`}>{SOURCE_LABELS[r.source] ?? r.source}</span>
          </td>
        );
      case "owner":
        return <td key={key} className="px-3 py-2.5 text-xs whitespace-nowrap">{ownerName(r.assignedTo) ? [r.assignedTo, ...coOwnerIds(r)].map((u) => ownerName(u)).filter(Boolean).join(", ") : branchName(r.branchId) ? <span className="text-muted-foreground">{branchName(r.branchId)} team</span> : <span className="text-amber-600 dark:text-amber-400">Unassigned</span>}</td>;
      case "branch":
        return <td key={key} className="px-3 py-2.5 text-xs whitespace-nowrap">{branchName(r.branchId)}</td>;
      case "contact":
        return (
          <td key={key} className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 min-w-0">
              {digits && (<>
                <a href={`tel:${r.phone}`} title={`Call ${r.phone}`} className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"><Phone className="w-3.5 h-3.5" /></a>
                <a href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer" title="WhatsApp" className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-green-600"><MessageSquare className="w-3.5 h-3.5" /></a>
              </>)}
              <span className="text-xs text-muted-foreground truncate max-w-48">{r.email || r.phone || "—"}</span>
            </div>
          </td>
        );
    }
    const d = defOf(key);
    const v = getValue(r, key);
    if (d?.type === "date" && v) {
      const t = new Date(v);
      // Last updated: the time instead of the date when it's today. Date added: always the time too
      const today = key === "updatedAt" && t.toDateString() === new Date().toDateString();
      return <td key={key} className="px-3 py-2.5 text-muted-foreground whitespace-nowrap tabular-nums" title={t.toLocaleString("en-IN")}>{today ? t.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : t.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit" })}{key === "createdAt" && <span className="text-muted-foreground/70">, {t.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</span>}</td>;
    }
    return <td key={key} className={`px-3 py-2.5 text-muted-foreground truncate max-w-44 ${d?.type === "number" ? "tabular-nums text-right" : ""}`} title={v}>{v || "—"}</td>;
  }

  const header = (key: string, label: string, right?: boolean) => (
    <th key={key} className={`px-3 py-2.5 font-medium whitespace-nowrap ${right ? "text-right" : ""}`}>
      <button onClick={() => toggleSort(key)} className="inline-flex items-center gap-1 hover:text-foreground">
        {label}
        {sort.key === key ? (sort.dir === 1 ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-40" />}
      </button>
    </th>
  );

  return (
    <div className="h-full flex flex-col gap-3 min-h-0">
      <div className="flex flex-wrap items-center gap-1.5">
        <FilterChip active={stageFilter === "all"} onClick={() => setStageFilter("all")} label="All" count={total} />
        {stages.map((s) => (
          <FilterChip key={s.id} active={stageFilter === s.id} onClick={() => setStageFilter(s.id)} label={s.name} count={counts[s.id]} color={s.color} />
        ))}
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {rows.length} shown · {formatValue(shownValue)} total value (excl. lost)
        </span>
        <ColumnPicker catalog={catalog} cols={shownCols} onChange={saveCols} />
      </div>

      {picked.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2 shadow-sm" role="region" aria-label="Bulk actions">
          <span className="text-sm font-medium tabular-nums mr-1">{picked.length} selected</span>
          {!confirmDel ? (<>
            <div className="w-40">
              <Dropdown size="sm" aria-label="Move selected to stage" placeholder="Move to stage…" disabled={busy} value="" onChange={(v) => bulk({ action: "update", stageId: v })}
                options={stages.map((st) => ({ value: st.id, label: st.name, color: st.color }))} menuWidth="content" />
            </div>
            <div className="w-40">
              <Dropdown size="sm" aria-label="Assign selected to" placeholder="Assign to…" disabled={busy} value="" onChange={(v) => bulk({ action: "update", assignedTo: v === "__none" ? null : v })}
                options={[{ value: "__none", label: "Unassigned" }, ...team.filter((t) => t.canAssign !== false).map((t) => ({ value: t.id, label: t.name }))]} menuWidth="content" />
            </div>
            {isAdmin && (
              <button onClick={() => setConfirmDel(true)} disabled={busy} className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50">
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
            )}
          </>) : (
            <>
              <span className="text-sm text-red-600 dark:text-red-400">Delete {picked.length} lead{picked.length === 1 ? "" : "s"} and their notes? This can’t be undone.</span>
              <button onClick={() => bulk({ action: "delete" })} disabled={busy} className="h-7 px-2.5 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-medium disabled:opacity-50">{busy ? "Deleting…" : "Yes, delete"}</button>
              <button onClick={() => setConfirmDel(false)} disabled={busy} className="h-7 px-2.5 rounded-md border text-xs hover:bg-muted">Cancel</button>
            </>
          )}
          {bulkError && <span className="text-xs text-red-600 dark:text-red-400">{bulkError}</span>}
          <button onClick={clearSel} className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><X className="w-3.5 h-3.5" /> Clear</button>
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-card">
            <tr className="border-b text-left text-muted-foreground">
              <th className="pl-3 pr-0 py-2.5 w-8">
                <input type="checkbox" checked={allOnPage} onChange={toggleAll} aria-label={w("Select all leads shown")} className="w-4 h-4 accent-indigo-600 cursor-pointer align-middle" />
              </th>
              {header("name", w("Lead"))}
              {shownCols.map((k) => header(k, defOf(k)?.label ?? k, k === "value" || defOf(k)?.type === "number"))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={shownCols.length + 2} className="px-3 py-10 text-center text-muted-foreground">{w("No leads match.")}</td></tr>
            )}
            {pageRows.map((r) => (
              <tr key={r.id} onClick={() => onOpenLead(r)} className={`border-b last:border-0 hover:bg-muted/50 cursor-pointer ${selected.has(r.id) ? "bg-indigo-50/60 dark:bg-indigo-950/30" : ""}`}>
                <td className="pl-3 pr-0 py-2.5 w-8" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggleOne(r.id)} aria-label={`Select ${r.name}`} className="w-4 h-4 accent-indigo-600 cursor-pointer align-middle" />
                </td>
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
                {shownCols.map((k) => cell(r, k))}
              </tr>
            ))}
            {rows.length > limit && (
              <tr><td colSpan={shownCols.length + 2} className="px-3 py-3 text-center">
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

function ColumnPicker({ catalog, cols, onChange }: { catalog: FieldDef[]; cols: string[]; onChange: (c: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node) && !inSelectList(e.target)) setOpen(false); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);
  const label = (k: string) => catalog.find((d) => d.key === k)?.label ?? k;
  const available = catalog.filter((d) => !cols.includes(d.key));
  const move = (i: number, d: -1 | 1) => { const a = [...cols]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; onChange(a); };
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-xs hover:bg-muted">
        <Columns3 className="w-3.5 h-3.5" /> Columns
      </button>
      {open && (
        <div className="pop-in origin-top-right absolute right-0 top-full mt-1 w-64 max-h-[70vh] overflow-y-auto rounded-lg border bg-popover shadow-lg p-2 text-sm z-30">
          <div className="px-1 pb-1 text-[11px] uppercase tracking-wide text-muted-foreground">{w("Shown (lead name is always first)")}</div>
          {cols.map((k, i) => (
            <div key={k} className="flex items-center gap-1 px-1 py-1 rounded hover:bg-accent">
              <span className="flex-1 truncate">{label(k)}</span>
              <button onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${label(k)} left`} className="p-1 rounded hover:bg-muted disabled:opacity-30"><ArrowUp className="w-3 h-3" /></button>
              <button onClick={() => move(i, 1)} disabled={i === cols.length - 1} aria-label={`Move ${label(k)} right`} className="p-1 rounded hover:bg-muted disabled:opacity-30"><ArrowDown className="w-3 h-3" /></button>
              <button onClick={() => onChange(cols.filter((c) => c !== k))} aria-label={`Hide ${label(k)}`} className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-red-500"><X className="w-3 h-3" /></button>
            </div>
          ))}
          {available.length > 0 && <div className="px-1 pt-2 pb-1 text-[11px] uppercase tracking-wide text-muted-foreground">Add a column</div>}
          {available.map((d) => (
            <button key={d.key} onClick={() => onChange([...cols, d.key])} className="w-full flex items-center gap-2 px-1 py-1 rounded hover:bg-accent text-left">
              <Plus className="w-3 h-3 text-muted-foreground" /> <span className="truncate">{d.label}</span>
              {d.custom && <span className="ml-auto text-[10px] text-muted-foreground">custom</span>}
            </button>
          ))}
          <button onClick={() => onChange(DEFAULT_COLS)} className="w-full mt-2 pt-2 border-t text-xs text-muted-foreground hover:text-foreground text-left px-1">Reset to default</button>
        </div>
      )}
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
