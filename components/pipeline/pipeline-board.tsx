"use client";

import { useState, useEffect, useCallback } from "react";
import { DndContext, DragEndEvent, DragOverlay, DragStartEvent, pointerWithin, rectIntersection } from "@dnd-kit/core";
import { Plus, Search, Bell, Settings, Users, Kanban, MessageSquare, ChevronDown, X, Loader2, Phone, Mail, Building2, IndianRupee, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

export function PipelineBoard() {
  const [stages, setStages] = useState<Stage[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showAddLead, setShowAddLead] = useState(false);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", company: "", phone: "", email: "", value: "", source: "manual", stageId: "new" });

  const fetchPipeline = useCallback(async () => {
    try {
      const res = await fetch("/api/pipeline");
      const data = await res.json();
      setStages(data);
    } catch (e) {
      console.error("Failed to load pipeline", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchPipeline(); }, [fetchPipeline]);

  const activeLead = activeId ? stages.flatMap((s) => s.leads).find((l) => l.id === activeId) : null;

  const totalValue = stages.filter((s) => s.id !== "lost").flatMap((s) => s.leads).reduce((sum, l) => sum + l.value, 0);
  const totalLeads = stages.flatMap((s) => s.leads).length;

  function handleDragStart(event: DragStartEvent) {
    setActiveId(event.active.id as string);
  }

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    setActiveId(null);
    if (!over) return;

    const activeLeadId = active.id as string;
    const overId = over.id as string;

    const sourceStage = stages.find((s) => s.leads.some((l) => l.id === activeLeadId));
    if (!sourceStage) return;

    const targetStage = stages.find((s) => s.id === overId) || stages.find((s) => s.leads.some((l) => l.id === overId));
    if (!targetStage || sourceStage.id === targetStage.id) return;

    const lead = sourceStage.leads.find((l) => l.id === activeLeadId)!;

    // Optimistic update
    setStages((prev) =>
      prev.map((s) => {
        if (s.id === sourceStage.id) return { ...s, leads: s.leads.filter((l) => l.id !== activeLeadId) };
        if (s.id === targetStage.id) return { ...s, leads: [...s.leads, { ...lead, stageId: s.id }] };
        return s;
      })
    );

    // Persist to DB
    try {
      await fetch(`/api/leads/${activeLeadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stageId: targetStage.id }),
      });
    } catch (e) {
      console.error("Failed to move lead", e);
      fetchPipeline(); // revert on failure
    }
  }

  async function handleAddLead(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, value: parseFloat(form.value) || 0 }),
      });
      setShowAddLead(false);
      setForm({ name: "", company: "", phone: "", email: "", value: "", source: "manual", stageId: "new" });
      fetchPipeline();
    } catch (e) {
      console.error("Failed to add lead", e);
    } finally {
      setSaving(false);
    }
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
            {!loading && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground bg-muted px-3 py-1.5 rounded-full">
                <span className="font-medium text-foreground">{totalLeads} leads</span>
                <span>·</span>
                <span>₹{(totalValue / 100000).toFixed(1)}L pipeline</span>
              </div>
            )}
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
            <Button size="sm" className="h-8 gap-1.5 bg-indigo-600 hover:bg-indigo-700" onClick={() => setShowAddLead(true)}>
              <Plus className="w-3.5 h-3.5" />
              Add Lead
            </Button>
          </div>
        </header>

        {/* Kanban */}
        <div className="flex-1 overflow-x-auto p-4">
          {loading ? (
            <div className="flex items-center justify-center h-full">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <DndContext
            collisionDetection={(args) => {
              // First check if pointer is directly over a droppable (catches empty columns)
              const pointerCollisions = pointerWithin(args);
              if (pointerCollisions.length > 0) return pointerCollisions;
              // Fall back to rect intersection for overlapping items
              return rectIntersection(args);
            }}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
              <div className="flex gap-3 h-full min-w-max">
                {stages.map((stage) => (
                  <PipelineColumn key={stage.id} stage={stage} search={search} onOpenLead={setSelectedLead} />
                ))}
              </div>
              <DragOverlay>
                {activeLead && <LeadCard lead={activeLead} isDragging />}
              </DragOverlay>
            </DndContext>
          )}
        </div>
      </main>

      {/* Lead Detail Panel */}
      {selectedLead && (
        <div className="fixed inset-0 bg-black/40 z-50 flex justify-end" onClick={() => setSelectedLead(null)}>
          <div className="w-full max-w-sm bg-card h-full shadow-2xl flex flex-col overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5 border-b">
              <h2 className="font-semibold text-base">Lead Details</h2>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setSelectedLead(null)}>
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="p-5 space-y-5">
              {/* Avatar + name */}
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-indigo-100 dark:bg-indigo-900 flex items-center justify-center shrink-0">
                  <span className="text-indigo-700 dark:text-indigo-300 text-lg font-bold">
                    {selectedLead.name.charAt(0)}
                  </span>
                </div>
                <div>
                  <p className="font-semibold text-base">{selectedLead.name}</p>
                  <p className="text-sm text-muted-foreground">{selectedLead.company}</p>
                </div>
              </div>

              {/* Stage badge */}
              <div className="flex items-center gap-2">
                {(() => {
                  const stage = stages.find(s => s.id === selectedLead.stageId);
                  return stage ? (
                    <span className="text-xs font-medium px-2.5 py-1 rounded-full text-white" style={{ backgroundColor: stage.color }}>
                      {stage.name}
                    </span>
                  ) : null;
                })()}
                <span className="text-xs text-muted-foreground">
                  Added {new Date(selectedLead.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}
                </span>
              </div>

              {/* Details */}
              <div className="space-y-3">
                <div className="flex items-center gap-3 text-sm">
                  <IndianRupee className="w-4 h-4 text-muted-foreground shrink-0" />
                  <span className="font-semibold">₹{selectedLead.value.toLocaleString("en-IN")}</span>
                </div>
                {selectedLead.phone && (
                  <div className="flex items-center gap-3 text-sm">
                    <Phone className="w-4 h-4 text-muted-foreground shrink-0" />
                    <a href={`tel:${selectedLead.phone}`} className="hover:underline">{selectedLead.phone}</a>
                  </div>
                )}
                {selectedLead.email && (
                  <div className="flex items-center gap-3 text-sm">
                    <Mail className="w-4 h-4 text-muted-foreground shrink-0" />
                    <span className="truncate">{selectedLead.email}</span>
                  </div>
                )}
                {selectedLead.company && (
                  <div className="flex items-center gap-3 text-sm">
                    <Building2 className="w-4 h-4 text-muted-foreground shrink-0" />
                    <span>{selectedLead.company}</span>
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="flex gap-2 pt-2">
                {selectedLead.phone && (
                  <a href={`https://wa.me/${selectedLead.phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" className="flex-1">
                    <Button variant="outline" size="sm" className="w-full gap-1.5 text-green-600 border-green-200 hover:bg-green-50">
                      <MessageSquare className="w-3.5 h-3.5" />
                      WhatsApp
                    </Button>
                  </a>
                )}
                {selectedLead.phone && (
                  <a href={`tel:${selectedLead.phone}`} className="flex-1">
                    <Button variant="outline" size="sm" className="w-full gap-1.5">
                      <Phone className="w-3.5 h-3.5" />
                      Call
                    </Button>
                  </a>
                )}
              </div>

              {/* Move stage */}
              <div className="space-y-2 pt-2 border-t">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Move to stage</p>
                <div className="flex flex-wrap gap-1.5">
                  {stages.map(s => (
                    <button
                      key={s.id}
                      disabled={s.id === selectedLead.stageId}
                      onClick={async () => {
                        setSelectedLead({ ...selectedLead, stageId: s.id });
                        setStages(prev => prev.map(stage => ({
                          ...stage,
                          leads: stage.id === selectedLead.stageId
                            ? stage.leads.filter(l => l.id !== selectedLead.id)
                            : stage.id === s.id
                            ? [...stage.leads, { ...selectedLead, stageId: s.id }]
                            : stage.leads,
                        })));
                        await fetch(`/api/leads/${selectedLead.id}`, {
                          method: "PATCH",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ stageId: s.id }),
                        });
                      }}
                      className="text-xs px-2.5 py-1 rounded-full text-white disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
                      style={{ backgroundColor: s.color }}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Lead Modal */}
      {showAddLead && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowAddLead(false)}>
          <div className="bg-card rounded-xl shadow-xl w-full max-w-md p-6 mx-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-base font-semibold">Add New Lead</h2>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setShowAddLead(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>

            <form onSubmit={handleAddLead} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 space-y-1.5">
                  <Label htmlFor="name">Name *</Label>
                  <Input id="name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ravi Sharma" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="company">Company</Label>
                  <Input id="company" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} placeholder="Sharma Traders" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="value">Deal Value (₹)</Label>
                  <Input id="value" type="number" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder="50000" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="phone">Phone</Label>
                  <Input id="phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+919876543210" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email</Label>
                  <Input id="email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="ravi@example.com" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="source">Source</Label>
                  <select
                    id="source"
                    value={form.source}
                    onChange={(e) => setForm({ ...form, source: e.target.value })}
                    className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="manual">Manual</option>
                    <option value="meta">Meta Ads</option>
                    <option value="google">Google Ads</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="form">Website Form</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="stageId">Stage</Label>
                  <select
                    id="stageId"
                    value={form.stageId}
                    onChange={(e) => setForm({ ...form, stageId: e.target.value })}
                    className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    {stages.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex gap-2 pt-1">
                <Button type="button" variant="outline" className="flex-1" onClick={() => setShowAddLead(false)}>Cancel</Button>
                <Button type="submit" className="flex-1 bg-indigo-600 hover:bg-indigo-700" disabled={saving}>
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : "Add Lead"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
