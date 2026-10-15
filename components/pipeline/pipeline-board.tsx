"use client";

import { useState, useEffect, useCallback } from "react";
import { DndContext, DragEndEvent, DragOverlay, DragStartEvent, KeyboardSensor, PointerSensor, TouchSensor, pointerWithin, rectIntersection, useSensor, useSensors } from "@dnd-kit/core";
import { Plus, Search, Bell, X, Loader2, Phone, Mail, Building2, IndianRupee, Pencil, Trash2, Check, MessageSquare, Columns3, List } from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PipelineColumn } from "./pipeline-column";
import { LeadCardView } from "./lead-card";
import { LeadList } from "./lead-list";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { LeadTracking } from "./lead-tracking";
import { LeadCustomFields } from "./lead-custom-fields";
import { StageDialog } from "./stage-dialog";
import { CustomFieldInput, useCustomFields } from "@/components/custom-fields/custom-field-input";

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
  type: "open" | "qualified" | "won" | "lost";
  leads: Lead[];
};

const EMPTY_FORM = { name: "", company: "", phone: "", email: "", value: "", source: "manual", stageId: "" };

export function PipelineBoard() {
  const [stages, setStages] = useState<Stage[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showAddLead, setShowAddLead] = useState(false);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState<Partial<Lead>>({});
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const { isAdmin } = useCurrentUser();
  const [view, setView] = useState<"board" | "list">("board");
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const customFields = useCustomFields(showAddLead);
  // undefined = closed, null = adding a new stage, Stage = editing it
  const [stageDialog, setStageDialog] = useState<Stage | null | undefined>(undefined);

  async function moveStage(id: string, dir: -1 | 1) {
    const ids = stages.map((s) => s.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    const snapshot = stages;
    setStages(ids.map((sid) => stages.find((s) => s.id === sid)!));
    const res = await fetch("/api/stages/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    }).catch(() => null);
    if (!res || !res.ok) setStages(snapshot);
  }

  // Remember board/list choice per browser
  useEffect(() => {
    try { if (localStorage.getItem("crm-pipeline-view") === "list") setView("list"); } catch {}
  }, []);
  function changeView(v: "board" | "list") {
    setView(v);
    try { localStorage.setItem("crm-pipeline-view", v); } catch {}
  }

  /** Move any lead to a stage (used by the list view). Reverts on failure. */
  async function moveLead(leadId: string, stageId: string) {
    const lead = stages.flatMap((s) => s.leads).find((l) => l.id === leadId);
    if (!lead || lead.stageId === stageId) return;
    const snapshot = stages;
    setStages((prev) =>
      prev.map((s) => ({
        ...s,
        leads: s.id === stageId ? [{ ...lead, stageId }, ...s.leads] : s.leads.filter((l) => l.id !== leadId),
      }))
    );
    const res = await fetch(`/api/leads/${leadId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stageId }),
    }).catch(() => null);
    if (!res || !res.ok) setStages(snapshot);
  }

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

  // Mouse: start dragging after 6px so a click still opens the lead.
  // Touch: press and hold briefly so the board can still scroll.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor)
  );

  const activeLead = activeId ? stages.flatMap((s) => s.leads).find((l) => l.id === activeId) : null;
  const totalValue = stages.filter((s) => s.type !== "lost").flatMap((s) => s.leads).reduce((sum, l) => sum + l.value, 0);
  const totalLeads = stages.flatMap((s) => s.leads).length;

  function openAddLead(stageId?: string) {
    setForm({ ...EMPTY_FORM, stageId: stageId ?? stages[0]?.id ?? "" });
    setCustomValues({});
    setShowAddLead(true);
  }

  function openDetail(lead: Lead) {
    setSelectedLead(lead);
    setEditMode(false);
  }

  function startEdit() {
    if (!selectedLead) return;
    setEditForm({
      name: selectedLead.name,
      company: selectedLead.company,
      phone: selectedLead.phone,
      email: selectedLead.email,
      value: selectedLead.value,
    });
    setEditMode(true);
  }

  async function saveEdit() {
    if (!selectedLead) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/leads/${selectedLead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editForm.name,
          company: editForm.company,
          phone: editForm.phone,
          email: editForm.email,
          value: typeof editForm.value === "string" ? parseFloat(editForm.value) || 0 : editForm.value,
        }),
      });
      const updated = await res.json();
      setSelectedLead(updated);
      setStages((prev) =>
        prev.map((s) => ({
          ...s,
          leads: s.leads.map((l) => (l.id === updated.id ? { ...l, ...updated } : l)),
        }))
      );
      setEditMode(false);
    } catch (e) {
      console.error("Failed to save lead", e);
    } finally {
      setSaving(false);
    }
  }

  async function deleteLead() {
    if (!selectedLead || !confirm(`Delete ${selectedLead.name}?`)) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/leads/${selectedLead.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "Could not delete lead");
        return;
      }
      setStages((prev) =>
        prev.map((s) => ({ ...s, leads: s.leads.filter((l) => l.id !== selectedLead.id) }))
      );
      setSelectedLead(null);
    } catch (e) {
      console.error("Failed to delete lead", e);
    } finally {
      setDeleting(false);
    }
  }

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

    const targetStage =
      stages.find((s) => s.id === overId) ||
      stages.find((s) => s.leads.some((l) => l.id === overId));
    if (!targetStage || sourceStage.id === targetStage.id) return;

    const lead = sourceStage.leads.find((l) => l.id === activeLeadId)!;

    setStages((prev) =>
      prev.map((s) => {
        if (s.id === sourceStage.id) return { ...s, leads: s.leads.filter((l) => l.id !== activeLeadId) };
        if (s.id === targetStage.id) return { ...s, leads: [...s.leads, { ...lead, stageId: s.id }] };
        return s;
      })
    );

    try {
      await fetch(`/api/leads/${activeLeadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stageId: targetStage.id }),
      });
    } catch (e) {
      console.error("Failed to move lead", e);
      fetchPipeline();
    }
  }

  async function handleAddLead(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, value: parseFloat(form.value) || 0, custom: customValues }),
      });
      setShowAddLead(false);
      setForm(EMPTY_FORM);
      fetchPipeline();
    } catch (e) {
      console.error("Failed to add lead", e);
    } finally {
      setSaving(false);
    }
  }

  async function moveLeadToStage(stageId: string) {
    if (!selectedLead || stageId === selectedLead.stageId) return;
    const updated = { ...selectedLead, stageId };
    setSelectedLead(updated);
    setStages((prev) =>
      prev.map((stage) => ({
        ...stage,
        leads:
          stage.id === selectedLead.stageId
            ? stage.leads.filter((l) => l.id !== selectedLead.id)
            : stage.id === stageId
            ? [...stage.leads, updated]
            : stage.leads,
      }))
    );
    await fetch(`/api/leads/${selectedLead.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stageId }),
    });
  }

  return (
    <div className="flex w-full h-full">
      <Sidebar />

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
            <div role="radiogroup" aria-label="View" className="flex rounded-lg border bg-muted/50 p-0.5 gap-0.5">
              {([["board", "Board", Columns3], ["list", "List", List]] as const).map(([v, label, Icon]) => (
                <button
                  key={v}
                  role="radio"
                  aria-checked={view === v}
                  onClick={() => changeView(v)}
                  className={`flex items-center gap-1.5 px-2.5 h-7 rounded-md text-xs transition-colors ${
                    view === v ? "bg-background text-foreground shadow-sm font-medium" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>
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
            <Button size="sm" className="h-8 gap-1.5 bg-indigo-600 hover:bg-indigo-700" onClick={() => openAddLead()}>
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
          ) : view === "list" ? (
            <LeadList stages={stages} search={search} onOpenLead={openDetail} onMoveLead={moveLead} />
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={(args) => {
                const pointerCollisions = pointerWithin(args);
                if (pointerCollisions.length > 0) return pointerCollisions;
                return rectIntersection(args);
              }}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              onDragCancel={() => setActiveId(null)}
            >
              <div className="flex gap-3 h-full min-w-max">
                {stages.map((stage) => (
                  <PipelineColumn
                    key={stage.id}
                    stage={stage}
                    search={search}
                    onOpenLead={openDetail}
                    onAddLead={() => openAddLead(stage.id)}
                    isAdmin={isAdmin}
                    isFirst={stages[0]?.id === stage.id}
                    isLast={stages[stages.length - 1]?.id === stage.id}
                    onEdit={() => setStageDialog(stage)}
                    onMove={(dir) => moveStage(stage.id, dir)}
                  />
                ))}
                {isAdmin && (
                  <button
                    onClick={() => setStageDialog(null)}
                    className="w-56 shrink-0 h-10 flex items-center justify-center gap-1.5 rounded-xl border border-dashed text-sm text-muted-foreground hover:text-foreground hover:bg-muted/50"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add stage
                  </button>
                )}
              </div>
              <DragOverlay>
                {activeLead && <LeadCardView lead={activeLead} lifted />}
              </DragOverlay>
            </DndContext>
          )}
        </div>
      </main>

      {stageDialog !== undefined && (
        <StageDialog stage={stageDialog} stages={stages} onClose={() => setStageDialog(undefined)} onChanged={fetchPipeline} />
      )}

      {/* Lead Detail Panel */}
      {selectedLead && (
        <div className="fixed inset-0 bg-black/40 z-50 flex justify-end" onClick={() => setSelectedLead(null)}>
          <div className="w-full max-w-sm bg-card h-full shadow-2xl flex flex-col" onClick={(e) => e.stopPropagation()}>
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b shrink-0">
              <h2 className="font-semibold text-base">Lead Details</h2>
              <div className="flex items-center gap-1">
                {!editMode && (
                  <>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={startEdit}>
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                    {isAdmin && (
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-red-500" onClick={deleteLead} disabled={deleting}>
                        {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      </Button>
                    )}
                  </>
                )}
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setSelectedLead(null)}>
                  <X className="w-4 h-4" />
                </Button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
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

              {/* Stage + date */}
              <div className="flex items-center gap-2 flex-wrap">
                {(() => {
                  const stage = stages.find((s) => s.id === selectedLead.stageId);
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

              {/* Details — view or edit */}
              {editMode ? (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label>Name</Label>
                    <Input value={editForm.name ?? ""} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Company</Label>
                    <Input value={editForm.company ?? ""} onChange={(e) => setEditForm({ ...editForm, company: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Deal Value (₹)</Label>
                    <Input type="number" value={editForm.value ?? ""} onChange={(e) => setEditForm({ ...editForm, value: e.target.value as unknown as number })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Phone</Label>
                    <Input value={editForm.phone ?? ""} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Email</Label>
                    <Input type="email" value={editForm.email ?? ""} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} />
                  </div>
                  <div className="flex gap-2 pt-1">
                    <Button variant="outline" className="flex-1" onClick={() => setEditMode(false)}>Cancel</Button>
                    <Button className="flex-1 bg-indigo-600 hover:bg-indigo-700 gap-1.5" onClick={saveEdit} disabled={saving}>
                      {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><Check className="w-3.5 h-3.5" /> Save</>}
                    </Button>
                  </div>
                </div>
              ) : (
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

                  {/* Quick actions */}
                  <div className="flex gap-2 pt-2">
                    {selectedLead.phone && (
                      <a href={`https://wa.me/${selectedLead.phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" className="flex-1">
                        <Button variant="outline" size="sm" className="w-full gap-1.5 text-green-600 border-green-200 hover:bg-green-50 dark:hover:bg-green-950">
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
                </div>
              )}

              {!editMode && (
                <LeadCustomFields
                  lead={selectedLead as unknown as { id: string; custom?: string | null }}
                  onSaved={(u) => {
                    const updated = u as unknown as Lead;
                    setSelectedLead(updated);
                    setStages((prev) => prev.map((s) => ({ ...s, leads: s.leads.map((l) => (l.id === updated.id ? { ...l, ...updated } : l)) })));
                  }}
                />
              )}
              {!editMode && <LeadTracking lead={selectedLead as unknown as Record<string, unknown>} />}

              {/* Move stage */}
              {!editMode && (
                <div className="space-y-2 pt-2 border-t">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Move to stage</p>
                  <div className="flex flex-wrap gap-1.5">
                    {stages.map((s) => (
                      <button
                        key={s.id}
                        disabled={s.id === selectedLead.stageId}
                        onClick={() => moveLeadToStage(s.id)}
                        className="text-xs px-2.5 py-1 rounded-full text-white disabled:opacity-40 disabled:cursor-not-allowed transition-opacity hover:opacity-80"
                        style={{ backgroundColor: s.color }}
                      >
                        {s.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add Lead Modal */}
      {showAddLead && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowAddLead(false)}>
          <div className="bg-card rounded-xl shadow-xl w-full max-w-md p-6 mx-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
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
                {customFields.map((f) => (
                  <div key={f.key} className={`space-y-1.5 ${f.type === "long_text" ? "col-span-2" : ""}`}>
                    <Label>{f.label}</Label>
                    <CustomFieldInput
                      field={f}
                      value={customValues[f.key] ?? ""}
                      onChange={(v) => setCustomValues((c) => ({ ...c, [f.key]: v }))}
                      className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                    />
                  </div>
                ))}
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
