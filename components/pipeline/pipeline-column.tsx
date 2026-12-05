"use client";

import { w } from "@/lib/words";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useRef, useState } from "react";
import { Plus, MoreHorizontal, Check, Pencil, ArrowLeft, ArrowRight, GripVertical, ArrowLeftToLine, ArrowRightToLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Stage, Lead } from "./pipeline-board";
import { LeadCard } from "./lead-card";
import { inSelectList } from "@/components/ui/select-field";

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
  /** Add a new stage just before (-1) or after (1) this one */
  onInsert?: (side: -1 | 1) => void;
}

/** Stage columns are dragged by their header; prefixed so they never clash with lead ids. */
export const stageDragId = (id: string) => `stage:${id}`;

type SortKey = "newest" | "oldest" | "value" | "name";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "newest", label: "Newest first" },
  { key: "oldest", label: "Oldest first" },
  { key: "value", label: "Highest value" },
  { key: "name", label: "Name A–Z" },
];

export function sortLeads(leads: Lead[], key: SortKey): Lead[] {
  const out = [...leads];
  switch (key) {
    case "newest": return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    case "oldest": return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    case "value": return out.sort((a, b) => b.value - a.value);
    case "name": return out.sort((a, b) => a.name.localeCompare(b.name));
  }
}

export function PipelineColumn({ stage, search, sort, onOpenLead, onAddLead, isAdmin, isFirst, isLast, onEdit, onMove, onInsert }: Props) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const sortable = useSortable({ id: stageDragId(stage.id), disabled: !isAdmin, data: { type: "stage" } });
  const [menuOpen, setMenuOpen] = useState(false);
  const [localSort, setSortBy] = useState<SortKey | null>(null);
  const sortBy = localSort ?? sort ?? "newest";
  useEffect(() => setSortBy(null), [sort]);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close the menu on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node) && !inSelectList(e.target)) setMenuOpen(false);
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

  const PAGE = 20;
  const [limit, setLimit] = useState(PAGE);
  const more = useRef<HTMLButtonElement>(null);
  const visible = filtered.slice(0, limit);
  const hidden = filtered.length - visible.length;

  // Reaching the bottom of the column loads the next batch, so a long column never builds everything at once
  useEffect(() => {
    const el = more.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((e) => { if (e[0]?.isIntersecting) setLimit((n) => n + PAGE); }, { rootMargin: "120px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hidden, limit]);

  const stageValue = stage.leads.reduce((sum, l) => sum + l.value, 0);

  return (
    <div ref={sortable.setNodeRef} style={{ transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition }}
      className={`flex flex-col w-72 shrink-0 h-full min-h-0 ${sortable.isDragging ? "opacity-40" : ""}`}>
      <div className="group/head flex items-center justify-between mb-2 px-1">
        <div className="flex items-center gap-2 min-w-0">
          {isAdmin && (
            <button type="button" {...sortable.attributes} {...sortable.listeners} aria-label={`Drag to move the ${stage.name} stage`} title="Drag to rearrange stages"
              className="-ml-1 p-0.5 rounded text-muted-foreground/50 hover:text-foreground hover:bg-muted cursor-grab active:cursor-grabbing touch-none opacity-60 group-hover/head:opacity-100 focus-visible:opacity-100">
              <GripVertical className="w-3.5 h-3.5" />
            </button>
          )}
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
              <div className="pop-in origin-top-right absolute right-0 top-full mt-1 w-48 rounded-lg border bg-popover shadow-lg p-1 text-sm z-30">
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
                    <div className="my-1 border-t" />
                    <button className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md hover:bg-accent text-left"
                      onClick={() => { setMenuOpen(false); onInsert?.(-1); }}>
                      <ArrowLeftToLine className="w-3.5 h-3.5" /> Add stage before
                    </button>
                    <button className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md hover:bg-accent text-left"
                      onClick={() => { setMenuOpen(false); onInsert?.(1); }}>
                      <ArrowRightToLine className="w-3.5 h-3.5" /> Add stage after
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
        className={`flex-1 min-h-0 flex flex-col rounded-xl transition-colors ${
          isOver
            ? "bg-indigo-50 dark:bg-indigo-950/30 ring-2 ring-indigo-300 dark:ring-indigo-700"
            : "bg-muted/50"
        }`}
      >
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2 p-2 pb-1">
          <SortableContext items={visible.map((l) => l.id)} strategy={verticalListSortingStrategy}>
            {visible.map((lead) => (
              <LeadCard key={lead.id} lead={lead} onOpen={onOpenLead} />
            ))}
          </SortableContext>
          {hidden > 0 && (
            <button ref={more} onClick={() => setLimit((n) => n + PAGE)}
              className="w-full shrink-0 py-2 rounded-lg border border-dashed text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60">
              Show {Math.min(PAGE, hidden)} more · {hidden} not shown
            </button>
          )}

          {filtered.length === 0 && !search && (
            <div className="flex flex-col items-center justify-center flex-1 py-6">
              <p className="text-xs text-muted-foreground">{w("Drop leads here")}</p>
            </div>
          )}
        </div>

        <div className="p-2 pt-0 shrink-0">
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start gap-1.5 text-xs text-muted-foreground hover:text-foreground h-7"
            onClick={onAddLead}
          >
            <Plus className="w-3.5 h-3.5" />
            Add lead
          </Button>
        </div>
      </div>
    </div>
  );
}
