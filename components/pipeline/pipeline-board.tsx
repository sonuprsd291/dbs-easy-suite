"use client";

import { useState } from "react";
import { DndContext, DragEndEvent, DragOverlay, DragStartEvent, closestCorners } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Plus, Search, Bell, Settings, Users, Kanban, MessageSquare, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PipelineColumn } from "./pipeline-column";
import { LeadCard } from "./lead-card";

export type Lead = {
  id: string;
  name: string;
  company: string;
  value: number;
  phone: string;
  email: string;
  source: "meta" | "google" | "whatsapp" | "form" | "manual";
  stageId: string;
  createdAt: string;
  avatar?: string;
};

export type Stage = {
  id: string;
  name: string;
  color: string;
  leads: Lead[];
};

const INITIAL_STAGES: Stage[] = [
  {
    id: "new",
    name: "New",
    color: "#6366f1",
    leads: [
      { id: "1", name: "Ravi Sharma", company: "Sharma Traders", value: 45000, phone: "+919876543210", email: "ravi@sharmatraders.com", source: "meta", stageId: "new", createdAt: "2026-10-08" },
      { id: "2", name: "Priya Mehta", company: "Mehta Jewels", value: 120000, phone: "+919812345678", email: "priya@mehtajewels.com", source: "google", stageId: "new", createdAt: "2026-10-07" },
    ],
  },
  {
    id: "contacted",
    name: "Contacted",
    color: "#f59e0b",
    leads: [
      { id: "3", name: "Arjun Patel", company: "Patel Auto Parts", value: 85000, phone: "+919823456789", email: "arjun@patelauto.com", source: "whatsapp", stageId: "contacted", createdAt: "2026-10-06" },
    ],
  },
  {
    id: "qualified",
    name: "Qualified",
    color: "#3b82f6",
    leads: [
      { id: "4", name: "Sunita Reddy", company: "Reddy Pharma", value: 250000, phone: "+919834567890", email: "sunita@reddypharma.com", source: "form", stageId: "qualified", createdAt: "2026-10-05" },
    ],
  },
  {
    id: "proposal",
    name: "Proposal",
    color: "#8b5cf6",
    leads: [],
  },
  {
    id: "won",
    name: "Won",
    color: "#10b981",
    leads: [
      { id: "5", name: "Kiran Kumar", company: "Kumar Textiles", value: 175000, phone: "+919845678901", email: "kiran@kumartextiles.com", source: "meta", stageId: "won", createdAt: "2026-10-03" },
    ],
  },
  {
    id: "lost",
    name: "Lost",
    color: "#ef4444",
    leads: [],
  },
];

export function PipelineBoard() {
  const [stages, setStages] = useState<Stage[]>(INITIAL_STAGES);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const activeLead = activeId
    ? stages.flatMap((s) => s.leads).find((l) => l.id === activeId)
    : null;

  const totalValue = stages
    .filter((s) => s.id !== "lost")
    .flatMap((s) => s.leads)
    .reduce((sum, l) => sum + l.value, 0);

  const totalLeads = stages.flatMap((s) => s.leads).length;

  function handleDragStart(event: DragStartEvent) {
    setActiveId(event.active.id as string);
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    setActiveId(null);
    if (!over) return;

    const activeLeadId = active.id as string;
    const overId = over.id as string;

    // Find source stage
    const sourceStage = stages.find((s) => s.leads.some((l) => l.id === activeLeadId));
    if (!sourceStage) return;

    // Determine target stage
    const targetStage = stages.find((s) => s.id === overId) || stages.find((s) => s.leads.some((l) => l.id === overId));
    if (!targetStage || sourceStage.id === targetStage.id) return;

    const lead = sourceStage.leads.find((l) => l.id === activeLeadId)!;

    setStages((prev) =>
      prev.map((s) => {
        if (s.id === sourceStage.id) return { ...s, leads: s.leads.filter((l) => l.id !== activeLeadId) };
        if (s.id === targetStage.id) return { ...s, leads: [...s.leads, { ...lead, stageId: s.id }] };
        return s;
      })
    );
  }

  return (
    <div className="flex w-full h-full">
      {/* Sidebar */}
      <aside className="w-60 bg-card border-r flex flex-col shrink-0">
        <div className="p-4 border-b">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center">
              <span className="text-white font-bold text-sm">C</span>
            </div>
            <span className="font-semibold text-sm">CRM Pro</span>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {[
            { icon: Kanban, label: "Pipeline", active: true },
            { icon: Users, label: "Leads" },
            { icon: MessageSquare, label: "WhatsApp" },
            { icon: Settings, label: "Settings" },
          ].map(({ icon: Icon, label, active }) => (
            <button
              key={label}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
                active
                  ? "bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-medium"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          ))}
        </nav>

        <div className="p-3 border-t">
          <button className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-accent text-sm">
            <div className="w-7 h-7 rounded-full bg-indigo-600 flex items-center justify-center">
              <span className="text-white text-xs font-medium">A</span>
            </div>
            <span className="flex-1 text-left text-sm">Admin</span>
            <ChevronDown className="w-3 h-3 text-muted-foreground" />
          </button>
        </div>
      </aside>

      {/* Main */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Topbar */}
        <header className="h-14 border-b bg-card px-6 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-4">
            <h1 className="text-base font-semibold">Pipeline</h1>
            <div className="flex items-center gap-2 text-xs text-muted-foreground bg-muted px-3 py-1.5 rounded-full">
              <span className="font-medium text-foreground">{totalLeads} leads</span>
              <span>·</span>
              <span>₹{(totalValue / 100000).toFixed(1)}L pipeline</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
              <Input
                placeholder="Search leads..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 h-8 w-52 text-sm"
              />
            </div>
            <Button variant="ghost" size="icon" className="h-8 w-8 relative">
              <Bell className="w-4 h-4" />
              <span className="absolute top-1 right-1 w-2 h-2 bg-indigo-600 rounded-full" />
            </Button>
            <Button size="sm" className="h-8 gap-1.5 bg-indigo-600 hover:bg-indigo-700">
              <Plus className="w-3.5 h-3.5" />
              Add Lead
            </Button>
          </div>
        </header>

        {/* Kanban */}
        <div className="flex-1 overflow-x-auto p-4">
          <DndContext
            collisionDetection={closestCorners}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            <div className="flex gap-3 h-full min-w-max">
              {stages.map((stage) => (
                <PipelineColumn key={stage.id} stage={stage} search={search} />
              ))}
            </div>

            <DragOverlay>
              {activeLead && <LeadCard lead={activeLead} isDragging />}
            </DragOverlay>
          </DndContext>
        </div>
      </main>
    </div>
  );
}