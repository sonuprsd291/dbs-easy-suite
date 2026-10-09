"use client";

import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Plus, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Stage, Lead } from "./pipeline-board";
import { LeadCard } from "./lead-card";

interface Props {
  stage: Stage;
  search: string;
  onOpenLead: (lead: Lead) => void;
  onAddLead: () => void;
}

export function PipelineColumn({ stage, search, onOpenLead, onAddLead }: Props) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });

  const filtered = stage.leads.filter(
    (l) =>
      !search ||
      l.name.toLowerCase().includes(search.toLowerCase()) ||
      l.company.toLowerCase().includes(search.toLowerCase())
  );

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
          <Button variant="ghost" size="icon" className="h-6 w-6">
            <MoreHorizontal className="w-3.5 h-3.5" />
          </Button>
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
        <SortableContext items={stage.leads.map((l) => l.id)} strategy={verticalListSortingStrategy}>
          {filtered.map((lead) => (
            <LeadCard key={lead.id} lead={lead} onOpen={onOpenLead} />
          ))}
        </SortableContext>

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
