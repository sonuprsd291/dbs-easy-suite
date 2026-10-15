"use client";

import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useEffect, useRef, useState } from "react";
import { Plus, MoreHorizontal, Check, Pencil, ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Stage, Lead } from "./pipeline-board";
import { LeadCard } from "./lead-card";

interface Props {
  stage: Stage;
  search: string;
  /** Board-wide sort; the column menu can override it */
  sort?: SortKey;
  onOpenLead: (lead: Lead) => void;
  onAddLead: () => void;
  isAdmin?: boolean;
  isFirst?: boolean;
  isLast?: boolean;
  onEdit?: () => void;
  onMove?: (dir: -1 | 1) => void;
}

type SortKey = "newest" | "oldest" | "value" | "name";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "newest", label: "Newest first" },
  { key: "oldest", label: "Oldest first" },
  { key: "value", label: "Highest value" },
  { key: "name", label: "Name A–Z" },
];

function sortLeads(leads: Lead[], key: SortKey): Lead[] {
  const out = [...leads];
  switch (key) {
    case "newest": return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    case "oldest": return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    case "value": return out.sort((a, b) => b.value - a.value);
    case "name": return out.sort((a, b) => a.name.localeCompare(b.name));
  }
}

export function PipelineColumn({ stage, search, sort, onOpenLead, onAddLead, isAdmin, isFirst, isLast, onEdit, onMove }: Props) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const [menuOpen, setMenuOpen] = useState(false);
  const [localSort, setSortBy] = useState<SortKey | null>(null);
  const sortBy = localSort ?? sort ?? "newest";
  useEffect(() => setSortBy(null), [sort]);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close the menu on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const q = search.toLowerCase();
  const filtered = sortLeads(
    stage.leads.filter(
      (l) => !search || l.name.toLowerCase().includes(q) || (l.company ?? "").toLowerCase().includes(q)
    ),
    sortBy
  );

  const [limit, setLimit] = useState(30);
  const visible = filtered.slice(0, limit);
  const hidden = filtered.length - visible.length;

  const stageValue = stage.leads.reduce((sum, l) => sum + l.value, 0);

  return (
    <div className="flex flex-col w-72 shrink-0">
      <div className="flex items-center justify-between mb-2 px-1">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: stage.color }} />
          <span className="text-sm font-medium">{stage.name}</span>
          <span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded-full">
            {stage.leads.length}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {stageValue > 0 && (
            <span className="text-xs text-muted-foreground">
              ₹{stageValue >= 100000 ? `${(stageValue / 100000).toFixed(1)}L` : `${(stageValue / 1000).toFixed(0)}K`}
            </span>
          )}
          <div className="relative" ref={menuRef}>
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              aria-label={`${stage.name} options`}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </Button>
            {menuOpen && (
              <div className="pop-in origin-top-right absolute right-0 top-full mt-1 w-44 rounded-lg border bg-popover shadow-lg p-1 text-sm z-30">
                <button
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md hover:bg-accent text-left"
                  onClick={() => { setMenuOpen(false); onAddLead(); }}
                >
                  <Plus className="w-3.5 h-3.5" /> Add lead here
                </button>
                {isAdmin && (
                  <>
                    <button className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md hover:bg-accent text-left"
                      onClick={() => { setMenuOpen(false); onEdit?.(); }}>
                      <Pencil className="w-3.5 h-3.5" /> Edit stage
                    </button>
                    <button disabled={isFirst} className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md hover:bg-accent text-left disabled:opacity-40 disabled:hover:bg-transparent"
                      onClick={() => { setMenuOpen(false); onMove?.(-1); }}>
                      <ArrowLeft className="w-3.5 h-3.5" /> Move left
                    </button>
                    <button disabled={isLast} className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md hover:bg-accent text-left disabled:opacity-40 disabled:hover:bg-transparent"
                      onClick={() => { setMenuOpen(false); onMove?.(1); }}>
                      <ArrowRight className="w-3.5 h-3.5" /> Move right
                    </button>
                  </>
                )}
                <div className="my-1 border-t" />
                <div className="px-2.5 pt-1 pb-0.5 text-[11px] uppercase tracking-wide text-muted-foreground">Sort by</div>
                {SORTS.map((o) => (
                  <button
                    key={o.key}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md hover:bg-accent text-left"
                    onClick={() => { setSortBy(o.key); setMenuOpen(false); }}
                  >
                    {o.label}
                    {sortBy === o.key && <Check className="w-3.5 h-3.5 text-indigo-600" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div
        ref={setNodeRef}
        className={`flex-1 flex flex-col gap-2 p-2 rounded-xl min-h-48 transition-colors ${
          isOver
            ? "bg-indigo-50 dark:bg-indigo-950/30 ring-2 ring-indigo-300 dark:ring-indigo-700"
            : "bg-muted/50"
        }`}
      >
        <SortableContext items={visible.map((l) => l.id)} strategy={verticalListSortingStrategy}>
          {visible.map((lead) => (
            <LeadCard key={lead.id} lead={lead} onOpen={onOpenLead} />
          ))}
        </SortableContext>
        {hidden > 0 && (
          <button onClick={() => setLimit((n) => n + 30)}
            className="w-full py-2 rounded-lg border border-dashed text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60">
            Show {Math.min(30, hidden)} more · {hidden} hidden
          </button>
        )}

        {filtered.length === 0 && !search && (
          <div className="flex flex-col items-center justify-center flex-1 py-6">
            <p className="text-xs text-muted-foreground">Drop leads here</p>
          </div>
        )}

        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-start gap-1.5 text-xs text-muted-foreground hover:text-foreground h-7 mt-auto"
          onClick={onAddLead}
        >
          <Plus className="w-3.5 h-3.5" />
          Add lead
        </Button>
      </div>
    </div>
  );
}
