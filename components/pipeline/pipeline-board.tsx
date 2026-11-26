"use client";

import { useCloseGuard } from "@/components/ui/close-guard";

import { celebrate } from "@/lib/celebrate";
import { BoardSkeleton, TableSkeleton } from "@/components/ui/skeletons";
import { Fragment, useState, useEffect, useCallback, useMemo } from "react";
import { useLiveRefresh } from "@/components/layout/use-live-refresh";
import { useRouter } from "next/navigation";
import { DndContext, DragEndEvent, DragOverlay, DragStartEvent, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, pointerWithin, rectIntersection, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, arrayMove, horizontalListSortingStrategy } from "@dnd-kit/sortable";
import { Plus, Search, X, Loader2, Columns3, List, RefreshCw } from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";
import { BellButton, NotificationPanel, useNotifications } from "@/components/layout/notification-bell";

/** Page-header bell: opens the same notification list as the sidebar bell (desktop only; phones use the More menu). */
/** The gap between two stage columns: an admin can hover it to add a stage there. */
function StageGap({ admin, label, onAdd }: { admin: boolean; label: string; onAdd: () => void }) {
  if (!admin) return <div className="w-3 shrink-0" aria-hidden />;
  return (
    <div className="group/gap relative w-3 shrink-0 flex justify-center">
      <span className="absolute inset-y-6 w-px bg-indigo-400/0 group-hover/gap:bg-indigo-400/60 transition-colors" aria-hidden />
      <button type="button" onClick={onAdd} aria-label={label} title={label}
        className="relative z-10 mt-0.5 h-6 w-6 rounded-full border bg-card text-muted-foreground shadow-sm flex items-center justify-center opacity-0 scale-75 transition group-hover/gap:opacity-100 group-hover/gap:scale-100 focus-visible:opacity-100 focus-visible:scale-100 hover:text-indigo-600 hover:border-indigo-400">
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

function HeaderBell() {
  const n = useNotifications();
  const [open, setOpen] = useState(false);
  return (
    <div className="hidden md:block">
      <BellButton unread={n.unread} onClick={() => setOpen((o) => !o)} className="!p-2" />
      {open && <NotificationPanel {...n} anchor="right" onClose={() => setOpen(false)} />}
    </div>
  );
}
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PipelineColumn, stageDragId } from "./pipeline-column";
import { CardViewMenu } from "./card-view";
import { LeadCardView } from "./lead-card";
import { LeadList } from "./lead-list";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { Dropdown } from "@/components/ui/dropdown";
import { useCustomFields as useCF } from "@/components/custom-fields/custom-field-input";
import { fieldDefs } from "@/lib/lead-fields";
import { FilterBar, DEFAULT_FILTERS, matchesFilters, type Filters } from "./filter-bar";
import { customDateBounds, pipelineDateBounds } from "@/lib/pipeline-date-range";
import { StageDialog } from "./stage-dialog";
import { LostReasonPrompt } from "./lost-reason";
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
  assignedTo?: string;
  custom?: string;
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
  const closeAddLead = useCallback(() => setShowAddLead(false), []);
  const addGuard = useCloseGuard(closeAddLead, { open: showAddLead });
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const router = useRouter();
  const { isAdmin, user: me } = useCurrentUser();
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [view, setView] = useState<"board" | "list">("board");
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const customFields = useCustomFields(showAddLead);
  // undefined = closed, null = adding a new stage, Stage = editing it
  const [stageDialog, setStageDialog] = useState<Stage | null | undefined>(undefined);
  /** Where a new stage will go (index); undefined = at the end */
  const [newStageAt, setNewStageAt] = useState<number | undefined>(undefined);
  const addStageAt = (index?: number) => { setNewStageAt(index); setStageDialog(null); };

  /** Save a new stage order (optimistic; reverts if the server refuses). */
  async function saveStageOrder(ids: string[]) {
    const snapshot = stages;
    setStages(ids.map((sid) => stages.find((s) => s.id === sid)!).filter(Boolean));
    const res = await fetch("/api/stages/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    }).catch(() => null);
    if (!res || !res.ok) setStages(snapshot);
  }

  async function moveStage(id: string, dir: -1 | 1) {
    const ids = stages.map((s) => s.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await saveStageOrder(ids);
  }

  // Remember board/list choice per browser
  useEffect(() => {
    try { if (localStorage.getItem("crm-pipeline-view") === "list") setView("list"); } catch {}
  }, []);
  useEffect(() => {
    try {
      const raw = localStorage.getItem("crm-pipeline-filters");
      if (!raw) return;
      const saved = { ...DEFAULT_FILTERS, ...JSON.parse(raw) } as Filters;
      if (saved.period === "custom" && !customDateBounds(saved.dateRange)) {
        saved.period = "all";
        saved.dateRange = null;
      }
      setFilters(saved);
    } catch { /* Ignore unreadable browser preferences. */ }
  }, []);
  function changeFilters(f: Filters) {
    setFilters(f);
    try { localStorage.setItem("crm-pipeline-filters", JSON.stringify(f)); } catch {}
  }
  function changeView(v: "board" | "list") {
    setView(v);
    try { localStorage.setItem("crm-pipeline-view", v); } catch {}
  }

  /** Move any lead to a stage (used by the list view). Reverts on failure. */
  const [lostFor, setLostFor] = useState<{ id: string; name: string } | null>(null);
  const [dupes, setDupes] = useState<{ id: string; name: string; phone: string | null; email: string | null }[]>([]);
  const askIfLost = (leadId: string, name: string, stageId: string) => {
    if (stages.find((s) => s.id === stageId)?.type === "lost") setLostFor({ id: leadId, name });
  };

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
    else {
      askIfLost(leadId, lead.name, stageId);
      if (stages.find((s) => s.id === stageId)?.type === "won") celebrate(`🎉 Deal won — ${lead.name}${lead.value ? ` · ₹${lead.value.toLocaleString("en-IN")}` : ""}`);
    }
  }

  const fetchPipeline = useCallback(async () => {
    try {
      const res = await fetch("/api/pipeline");
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data)) setStages(data);
    } catch (e) {
      console.error("Failed to load pipeline", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchPipeline(); }, [fetchPipeline]);
  // New leads and teammates' moves appear without a reload (not while dragging or editing)
  useLiveRefresh(fetchPipeline, !!activeId || showAddLead || stageDialog !== undefined || !!lostFor);

  // Mouse: start dragging after 6px so a click still opens the lead.
  // Touch: press and hold briefly so the board can still scroll.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor)
  );

  const activeLead = activeId ? stages.flatMap((s) => s.leads).find((l) => l.id === activeId) : null;
  const activeStage = activeId?.startsWith("stage:") ? stages.find((s) => s.id === activeId.slice(6)) ?? null : null;
  const cfDefs = useCF(true);
  const visibleStages = useMemo(
    () => {
      const defs = fieldDefs(cfDefs);
      const dates = pipelineDateBounds(filters.period, filters.dateRange);
      return stages.map((s) => ({ ...s, leads: s.leads.filter((l) => matchesFilters(l, filters, me?.id, defs, dates)) }));
    },
    [stages, filters, me?.id, cfDefs]
  );
  const totalValue = visibleStages.filter((s) => s.type !== "lost").flatMap((s) => s.leads).reduce((sum, l) => sum + l.value, 0);
  const totalLeads = visibleStages.flatMap((s) => s.leads).length;

  useEffect(() => {
    const open = () => openAddLead();
    window.addEventListener("crm:add-lead", open);
    if (new URLSearchParams(window.location.search).has("add")) { window.history.replaceState(null, "", "/crm/pipeline"); setTimeout(open, 400); }
    return () => window.removeEventListener("crm:add-lead", open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stages.length]);

  function openAddLead(stageId?: string) {
    setDupes([]);
    setForm({ ...EMPTY_FORM, stageId: stageId ?? stages[0]?.id ?? "" });
    setCustomValues({});
    setShowAddLead(true);
  }

  function openDetail(lead: Lead) {
    router.push(`/crm/leads/${lead.id}`);
  }

  function handleDragStart(event: DragStartEvent) {
    setActiveId(event.active.id as string);
  }

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    setActiveId(null);
    if (!over) return;

    // A whole stage was dragged to a new place
    if (String(active.id).startsWith("stage:")) {
      const ids = stages.map((s) => s.id);
      const from = ids.indexOf(String(active.id).slice(6));
      const overStage = String(over.id).startsWith("stage:") ? String(over.id).slice(6) : stages.find((s) => s.id === over.id || s.leads.some((l) => l.id === over.id))?.id;
      const to = overStage ? ids.indexOf(overStage) : -1;
      if (from >= 0 && to >= 0 && from !== to) await saveStageOrder(arrayMove(ids, from, to));
      return;
    }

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
      const r = await fetch(`/api/leads/${activeLeadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stageId: targetStage.id }),
      });
      if (r.ok && targetStage.type === "lost") setLostFor({ id: activeLeadId, name: lead.name });
      if (r.ok && targetStage.type === "won") celebrate(`🎉 Deal won — ${lead.name}${lead.value ? ` · ₹${lead.value.toLocaleString("en-IN")}` : ""}`);
    } catch (e) {
      console.error("Failed to move lead", e);
      fetchPipeline();
    }
  }

  async function handleAddLead(e: React.FormEvent | null, force = false) {
    e?.preventDefault();
    setSaving(true);
    try {
      const r = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, value: parseFloat(form.value) || 0, custom: customValues, force }),
      });
      if (r.status === 409) {
        const d = await r.json().catch(() => ({}));
        setDupes(d.duplicates ?? []);
        return;
      }
      setDupes([]);
      setShowAddLead(false);
      setForm(EMPTY_FORM);
      fetchPipeline();
    } catch (e) {
      console.error("Failed to add lead", e);
    } finally {
      setSaving(false);
    }
  }

  const actions = (
    <>
      <button type="button" onClick={async () => { setRefreshing(true); await fetchPipeline(); setTimeout(() => setRefreshing(false), 400); }}
        title="Refresh" aria-label="Refresh pipeline" className="h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-md border text-muted-foreground hover:text-foreground hover:bg-muted">
        <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
      </button>
      {view === "board" && <CardViewMenu />}
      <HeaderBell />
      <Button size="sm" className="h-8 shrink-0 gap-1.5 bg-indigo-600 hover:bg-indigo-700" onClick={() => openAddLead()} aria-label="Add lead">
        <Plus className="w-3.5 h-3.5" />
        <span className="hidden md:inline">Add Lead</span>
      </Button>
    </>
  );

  return (
    <div className="flex w-full h-full">
      <Sidebar />

      {/* Main */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Topbar */}
        <header className="border-b bg-card px-3 md:px-6 py-2 shrink-0 flex flex-col gap-2 xl:min-h-14 xl:flex-row xl:items-center xl:justify-between">
          {/* Row 1 on phones: title, totals and actions; on wider screens the actions sit on the right */}
          <div className="flex items-center gap-3 md:gap-4 min-w-0 min-h-9">
            <h1 className="text-base font-semibold shrink-0">Pipeline</h1>
            {!loading && (
              <div className="hidden sm:flex items-center gap-2 text-xs text-muted-foreground bg-muted px-3 py-1.5 rounded-full whitespace-nowrap">
                <span className="font-medium text-foreground">{totalLeads} leads</span>
                <span>·</span>
                <span>₹{(totalValue / 100000).toFixed(1)}L pipeline</span>
              </div>
            )}
            <div className="ml-auto flex items-center gap-2 xl:hidden">{actions}</div>
          </div>

          <div className="flex items-center gap-2 min-w-0 xl:justify-end xl:shrink-0">
            <div role="radiogroup" aria-label="View" className="flex shrink-0 rounded-lg border bg-muted/50 p-0.5 gap-0.5">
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
            <div className="relative flex-1 min-w-0 xl:flex-none">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
              <Input
                type="search"
                name="lead-search"
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
                aria-label="Search leads"
                placeholder="Search leads..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 h-8 w-full xl:w-52 text-sm"
              />
            </div>
            <div className="hidden xl:flex items-center gap-2">{actions}</div>
          </div>
        </header>

        <FilterBar filters={filters} onChange={changeFilters} showSort={view === "board"} />

        {/* Kanban */}
        <div className="flex-1 overflow-x-auto p-3 md:p-4">
          {loading ? (
            view === "list" ? <TableSkeleton /> : <BoardSkeleton />
          ) : view === "list" ? (
            <LeadList stages={visibleStages} search={search} onOpenLead={openDetail} onMoveLead={moveLead} onChanged={fetchPipeline} isAdmin={isAdmin} />
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={(args) => {
                // Dragging a stage: only other stages count, nearest one wins
                if (String(args.active.id).startsWith("stage:")) {
                  return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => String(c.id).startsWith("stage:")) });
                }
                // Dragging a lead: stage columns (not their drag handles) are the targets
                args = { ...args, droppableContainers: args.droppableContainers.filter((c) => !String(c.id).startsWith("stage:")) };
                const pointerCollisions = pointerWithin(args);
                if (pointerCollisions.length > 0) return pointerCollisions;
                return rectIntersection(args);
              }}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              onDragCancel={() => setActiveId(null)}
            >
              <SortableContext items={visibleStages.map((s) => stageDragId(s.id))} strategy={horizontalListSortingStrategy}>
              <div className="flex h-full min-w-max">
                {visibleStages.map((stage, index) => (
                  <Fragment key={stage.id}>
                  {/* Hover the gap between two stages to add one there */}
                  {index > 0 && <StageGap admin={isAdmin} label={`Add a stage between ${visibleStages[index - 1].name} and ${stage.name}`} onAdd={() => addStageAt(index)} />}
                  <PipelineColumn
                    key={stage.id}
                    stage={stage}
                    search={search}
                    sort={filters.sort}
                    onOpenLead={openDetail}
                    onAddLead={() => openAddLead(stage.id)}
                    isAdmin={isAdmin}
                    isFirst={stages[0]?.id === stage.id}
                    isLast={stages[stages.length - 1]?.id === stage.id}
                    onEdit={() => setStageDialog(stage)}
                    onMove={(dir) => moveStage(stage.id, dir)}
                    onInsert={(side) => addStageAt(side < 0 ? index : index + 1)}
                  />
                  </Fragment>
                ))}
                {isAdmin && (
                  <button
                    onClick={() => addStageAt()}
                    className="ml-3 w-56 shrink-0 h-10 flex items-center justify-center gap-1.5 rounded-xl border border-dashed text-sm text-muted-foreground hover:text-foreground hover:bg-muted/50"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add stage
                  </button>
                )}
              </div>
              </SortableContext>
              <DragOverlay>
                {activeLead && <LeadCardView lead={activeLead} lifted />}
                {activeStage && (
                  <div className="w-72 rounded-xl border bg-card/95 shadow-xl px-3 py-2.5 flex items-center gap-2 rotate-1">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: activeStage.color }} />
                    <span className="text-sm font-medium">{activeStage.name}</span>
                    <span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded-full">{activeStage.leads.length}</span>
                  </div>
                )}
              </DragOverlay>
            </DndContext>
          )}
        </div>
      </main>

      {stageDialog !== undefined && (
        <StageDialog stage={stageDialog} stages={stages} position={stageDialog ? undefined : newStageAt} onClose={() => setStageDialog(undefined)} onChanged={fetchPipeline} />
      )}

      {lostFor && <LostReasonPrompt leadId={lostFor.id} leadName={lostFor.name} onDone={() => setLostFor(null)} />}

      {/* Add Lead Modal */}
      {showAddLead && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 fade-in-fast" onClick={addGuard.request}>
          <div {...addGuard.track} className="pop-in bg-card rounded-xl shadow-xl w-full max-w-md p-6 mx-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            {addGuard.bar && <div className="mb-4">{addGuard.bar}</div>}
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-base font-semibold">Add New Lead</h2>
              <Button data-no-dirty variant="ghost" size="icon" className="h-7 w-7" onClick={addGuard.request}>
                <X className="w-4 h-4" />
              </Button>
            </div>

            <form onSubmit={(e) => handleAddLead(e)} className="space-y-4">
              {dupes.length > 0 && (
                <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 p-3 text-sm space-y-2">
                  <p className="font-medium">This person may already be in your CRM:</p>
                  <ul className="space-y-1">
                    {dupes.map((d) => (
                      <li key={d.id}><a href={`/crm/leads/${d.id}`} className="text-indigo-600 hover:underline">{d.name}</a> <span className="text-muted-foreground text-xs">{d.phone || d.email}</span></li>
                    ))}
                  </ul>
                  <button type="button" onClick={() => handleAddLead(null, true)} className="text-xs underline text-muted-foreground hover:text-foreground">Add as a new lead anyway</button>
                </div>
              )}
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
                  <Dropdown
                    aria-label="Source"
                    value={form.source}
                    onChange={(v) => setForm({ ...form, source: v })}
                    options={[
                      { value: "manual", label: "Manual" },
                      { value: "meta", label: "Meta Ads" },
                      { value: "google", label: "Google Ads" },
                      { value: "whatsapp", label: "WhatsApp" },
                      { value: "form", label: "Website Form" },
                    ]}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="stageId">Stage</Label>
                  <Dropdown
                    aria-label="Stage"
                    value={form.stageId}
                    onChange={(v) => setForm({ ...form, stageId: v })}
                    options={stages.map((st) => ({ value: st.id, label: st.name, color: st.color }))}
                  />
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
