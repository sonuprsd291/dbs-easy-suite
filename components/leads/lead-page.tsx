"use client";

import { w } from "@/lib/words";
import { userHasApp } from "@/lib/apps";
import { celebrate } from "@/lib/celebrate";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ShareInChat } from "@/components/team-chat/share-in-chat";
import { useRouter } from "next/navigation";
import { FileText, ArrowLeft, ArrowRight, CalendarClock, CalendarPlus, Check, Clock, Copy, History, IndianRupee, ListChecks, Loader2, Mail, MessageCircle, Paperclip, Pencil, Phone, Building2, MapPin, ReceiptText, SlidersHorizontal, Tag as TagIcon, Trash2, Trophy, Plus, UserRound, X, XCircle } from "lucide-react";
import { parseTags } from "@/lib/tags";
import { Sidebar } from "@/components/layout/sidebar";
import { Dropdown } from "@/components/ui/dropdown";
import { useTeam } from "@/components/auth/use-team";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { moduleOn } from "@/lib/modules";
import { LeadTracking } from "@/components/pipeline/lead-tracking";
import { LeadAdCost, useLeadAdCost } from "@/components/paid/lead-cost";
import { LeadCustomFields } from "@/components/pipeline/lead-custom-fields";
import { useCustomFields } from "@/components/custom-fields/custom-field-input";
import { usePacks } from "@/components/packs/registry";
import { QuickInvoice } from "@/components/invoices/quick-invoice";
import { SOURCE_COLORS, SOURCE_LABELS } from "@/components/pipeline/lead-card";
import { LeadPageSkeleton } from "@/components/ui/skeletons";
import { LeadActivity } from "./lead-activity";
import { LeadTasks } from "./lead-tasks";
import { LeadFiles } from "./lead-files";
import { LeadEmail } from "./lead-email";
import { parseEntries, LABELS, type Entry } from "@/lib/lead-contacts";
import { ChatPanel } from "@/components/inbox/chat-panel";
import { LostReasonPrompt } from "@/components/pipeline/lost-reason";
import { WhatsAppMenu } from "@/components/leads/whatsapp-menu";
import { LeadAi } from "@/components/leads/lead-ai";
import { DateTimeField, formatDue } from "@/components/ui/datetime-field";
import { SelectField } from "@/components/ui/select-field";
import { PhoneSheet } from "@/components/mobile/ui";
import { usePhone } from "@/components/mobile/use-phone";
import { ChevronLeft, ChevronRight } from "lucide-react";

type FullLead = Record<string, unknown> & {
  id: string; name: string; company: string | null; phone: string | null; email: string | null;
  value: number; source: "meta" | "google" | "whatsapp" | "form" | "manual" | "instagram" | "facebook"; stageId: string; createdAt: string;
  custom?: string | null; notes?: string | null; assignedTo?: string | null; extraPhones?: string | null; extraEmails?: string | null; phoneLabel?: string | null; emailLabel?: string | null;
};
type StageRow = { id: string; name: string; color: string; type?: string };
type Dup = { id: string; name: string; phone: string | null; email: string | null };
type Tab = "activity" | "details" | "whatsapp" | "email" | "tasks" | "files" | `pack:${string}`;

export function LeadPage({ id }: { id: string }) {
  const router = useRouter();
  const { isAdmin, user: me } = useCurrentUser();
  const { modules, features } = usePublicConfig();
  // Quotes and invoices only for people who can open Billing
  const canBill = moduleOn(modules, "invoice") && userHasApp(me, "invoice");
  // A repair business bills from the job: no Quote button, just Invoice
  const canQuote = canBill && !moduleOn(modules, "repair");
  const canMeet = modules.includes("calendar") && userHasApp(me, "calendar");
  const [lead, setLead] = useState<FullLead | null>(null);
  const [stages, setStages] = useState<StageRow[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");
  const [tab, setTab] = useState<Tab>("activity");
  const [stageSheet, setStageSheet] = useState(false);
  const phone = usePhone();
  const [counts, setCounts] = useState({ tasks: 0, files: 0 });
  const [convId, setConvId] = useState<string | null>(null);
  const [activityKey, setActivityKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: "", company: "", phone: "", email: "", address: "", city: "", state: "", zip: "", value: "" });
  const [extraPhones, setExtraPhones] = useState<Entry[]>([]);
  const [extraEmails, setExtraEmails] = useState<Entry[]>([]);
  const [labels, setLabels] = useState({ phone: "", email: "" });
  const [mailTo, setMailTo] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [dupes, setDupes] = useState<Dup[]>([]);
  const [askLost, setAskLost] = useState(false);
  const [merging, setMerging] = useState(false);
  const [editValue, setEditValue] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [l, s] = await Promise.all([
        fetch(`/api/leads/${id}`, { cache: "no-store" }),
        fetch("/api/stages", { cache: "no-store" }),
      ]).catch(() => [null, null] as const);
      if (!alive) return;
      if (!l || !l.ok) { setState("missing"); return; }
      setLead(await l.json());
      if (s && s.ok) setStages(await s.json());
      setState("ready");
    })();
    return () => { alive = false; };
  }, [id]);

  const refreshCounts = useCallback(async () => {
    const get = (u: string) => fetch(u, { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).catch(() => []);
    const [t, f, d] = await Promise.all([get(`/api/tasks?leadId=${id}&status=open`), get(`/api/leads/${id}/attachments`), get(`/api/leads/${id}/documents`)]);
    setCounts({ tasks: t.length, files: f.length + (Array.isArray(d) ? d.length : 0) });
  }, [id]);
  useEffect(() => { refreshCounts(); }, [refreshCounts]);
  useEffect(() => {
    fetch(`/api/leads/${id}/duplicates`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).then(setDupes).catch(() => {});
  }, [id]);
  useEffect(() => {
    fetch(`/api/whatsapp/conversations?leadId=${id}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: { id: string }[]) => setConvId(rows[0]?.id ?? null))
      .catch(() => {});
  }, [id]);

  async function patch(body: Record<string, unknown>) {
    const r = await fetch(`/api/leads/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Could not save");
    const updated = await r.json();
    setLead(updated);
    return updated;
  }

  const adCost = useLeadAdCost(id, isAdmin);
  const team = useTeam();
  const packs = usePacks();
  // A pack's tab (Repair → Devices) is what matters most on its customers, so it opens first
  const firstPackTab = packs.flatMap((p) => (p.leadTabs ?? []).map((t) => `pack:${p.id}:${t.key}` as Tab))[0];
  useEffect(() => { if (firstPackTab) setTab((t) => (t === "activity" ? firstPackTab : t)); }, [firstPackTab]);
  // Quote / Invoice: a draft right here, previewed in a popup (lines from a pack, e.g. unbilled repairs, when it has some)
  const [quick, setQuick] = useState<"invoice" | "quote" | null>(null);
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => { fetch("/api/branches").then((r) => (r.ok ? r.json() : { branches: [] })).then((d) => setBranches(d.branches ?? [])).catch(() => {}); }, []);
  const customFields = useCustomFields();
  // Extra owners, when "More than one owner per lead" is on
  const multiOwner = !!features?.multiOwner;
  const coOwners: string[] = (() => { try { const a = JSON.parse(String((lead as { coOwners?: string | null } | null)?.coOwners ?? "[]")); return Array.isArray(a) ? a.map(String) : []; } catch { return []; } })();
  async function setCoOwners(next: string[]) {
    setError("");
    try { await patch({ coOwners: next }); setActivityKey((k) => k + 1); } catch (e) { setError(e instanceof Error ? e.message : "Could not change the owners"); }
  }
  async function changeOwner(v: string) {
    if (!lead || (v || null) === (lead.assignedTo ?? null)) return;
    setError("");
    try { await patch({ assignedTo: v || null }); setActivityKey((k) => k + 1); } catch (e) { setError(e instanceof Error ? e.message : "Could not assign"); }
  }

  async function changeStage(stageId: string) {
    if (!lead || stageId === lead.stageId) return;
    setError("");
    try {
      await patch({ stageId });
      setActivityKey((k) => k + 1);
      const ty = stages.find((s) => s.id === stageId)?.type;
      if (ty === "lost") setAskLost(true);
      if (ty === "won") celebrate(`🎉 Deal won — ${lead.name}`);
    } catch (e) { setError(e instanceof Error ? e.message : w("Could not move lead")); }
  }

  function startEdit() {
    if (!lead) return;
    setForm({ name: lead.name, company: lead.company ?? "", phone: lead.phone ?? "", email: lead.email ?? "", address: String(lead.address ?? ""), city: String(lead.city ?? ""), state: String(lead.state ?? ""), zip: String(lead.zip ?? ""), value: String(lead.value ?? 0) });
    setExtraPhones(parseEntries(lead.extraPhones)); setExtraEmails(parseEntries(lead.extraEmails)); setLabels({ phone: lead.phoneLabel ?? "", email: lead.emailLabel ?? "" });
    setError(""); setEditing(true);
  }

  async function saveEdit() {
    if (!form.name.trim()) { setError("Name is required"); return; }
    setSaving(true); setError("");
    try {
      await patch({ name: form.name, company: form.company, phone: form.phone, email: form.email, address: form.address, city: form.city, state: form.state, zip: form.zip, phoneLabel: labels.phone, emailLabel: labels.email, extraPhones: extraPhones.filter((x) => x.v.trim()), extraEmails: extraEmails.filter((x) => x.v.trim()), value: parseFloat(form.value) || 0 });
      setEditing(false);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save"); }
    finally { setSaving(false); }
  }

  // No single owner but in a branch: the branch team has it ("Delhi team"), not nobody
  const branchName = branches.find((b) => b.id === lead?.branchId)?.name;
  const noOwner = branchName ? `${branchName} team` : "Unassigned";
  async function changeBranch(branchId: string) {
    try { await patch({ branchId: branchId || null }); setActivityKey((k) => k + 1); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not change the branch"); }
  }

  async function saveValue() {
    if (editValue === null || !lead) return;
    const v = parseFloat(editValue) || 0;
    setEditValue(null);
    if (v === (lead.value ?? 0)) return;
    try { await patch({ value: v }); setActivityKey((k) => k + 1); } catch (e) { setError(e instanceof Error ? e.message : "Could not save"); }
  }

  async function setFollowUp(v: string) {
    setError("");
    try { await patch({ nextFollowUpAt: v || null }); setActivityKey((k) => k + 1); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not save"); }
  }

  async function mergeInto(otherId: string) {
    if (!confirm(w("Merge this lead into the other one? Notes, tasks, files and chats move over, and this lead is removed."))) return;
    setMerging(true);
    const r = await fetch(`/api/leads/${id}/merge`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ intoId: otherId }) }).catch(() => null);
    if (r && r.ok) router.push(`/crm/leads/${otherId}`);
    else { setError("Could not merge"); setMerging(false); }
  }

  async function remove() {
    if (!lead || !confirm(`Delete ${lead.name}? Their comments, tasks and files are deleted too.`)) return;
    setDeleting(true);
    const r = await fetch(`/api/leads/${id}`, { method: "DELETE" }).catch(() => null);
    if (r && r.ok) router.push("/crm/pipeline");
    else { setError(w("Could not delete lead")); setDeleting(false); }
  }

  const shell = (children: React.ReactNode) => (
    <div className="app-shell bg-background">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">{children}</main>
    </div>
  );

  if (state === "loading") return shell(<LeadPageSkeleton />);
  if (state === "missing" || !lead) {
    return shell(
      <div className="flex flex-col items-center justify-center h-full gap-3 text-center p-6">
        <p className="font-medium">{w("Lead not found")}</p>
        <p className="text-sm text-muted-foreground">It may have been deleted.</p>
        <Link href="/crm/pipeline" className="text-sm text-indigo-600 hover:underline">Back to pipeline</Link>
      </div>
    );
  }

  const stage = stages.find((s) => s.id === lead.stageId);
  const digits = (lead.phone || "").replace(/\D/g, "");
  const customVals = (() => { try { return JSON.parse(String(lead.custom ?? "{}")) as Record<string, unknown>; } catch { return {}; } })();
  const filledCustom = customFields.filter((f) => String(customVals[f.key] ?? "").trim()).length;
  const hasCustom = customFields.length > 0;
  const tabs: { key: Tab; label: string; icon: React.ComponentType<{ className?: string }>; count?: number }[] = [
    { key: "activity", label: "Activity", icon: History },
    ...(hasCustom ? [{ key: "details" as Tab, label: "Details", icon: SlidersHorizontal, count: filledCustom }] : []),
    ...(convId ? [{ key: "whatsapp" as Tab, label: "WhatsApp", icon: MessageCircle }] : []),
    ...(lead.email ? [{ key: "email" as Tab, label: "Email", icon: Mail }] : []),
    { key: "tasks", label: "Tasks", icon: ListChecks, count: counts.tasks },
    { key: "files", label: "Files", icon: Paperclip, count: counts.files },
    // Industry packs' tabs (e.g. Repair → Devices) sit right after Activity
  ];
  const packTabs = packs.flatMap((p) => (p.leadTabs ?? []).map((t) => ({ ...t, key: `pack:${p.id}:${t.key}` as Tab })));
  tabs.splice(0, 0, ...packTabs.map((t) => ({ key: t.key, label: t.label, icon: t.icon })));
  const slotLead = { id: lead.id, name: lead.name, phone: lead.phone, email: lead.email, company: lead.company, assignedTo: lead.assignedTo };
  const openStages = stages.filter((s) => s.type !== "won" && s.type !== "lost");
  const wonStage = stages.find((s) => s.type === "won");
  const lostStage = stages.find((s) => s.type === "lost");
  const curIdx = openStages.findIndex((s) => s.id === lead.stageId);
  const closed = stage?.type === "won" || stage?.type === "lost";
  const next = !closed && curIdx >= 0 ? openStages[curIdx + 1] ?? null : null;
  const tags = parseTags(lead.tags as string | null);
  const follow = lead.nextFollowUpAt ? String(lead.nextFollowUpAt) : "";
  const overdue = !!follow && Date.parse(follow) < Date.now();
  const days = Math.max(0, Math.floor((Date.now() - Date.parse(lead.createdAt)) / 864e5));
  const accent = stage?.color ?? "#6366f1";
  const btn = "inline-flex items-center gap-1.5 h-9 rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted transition-colors";
  // Header actions: buttons on a computer, labelled tiles on a phone
  const tile = `${btn} max-sm:h-16 max-sm:flex-col max-sm:justify-center max-sm:gap-1 max-sm:rounded-2xl max-sm:px-1 max-sm:text-xs`;

  return shell(
    <div className="max-w-6xl mx-auto p-4 md:p-6 space-y-5">
      {askLost && <LostReasonPrompt leadId={id} leadName={lead.name} onDone={() => { setAskLost(false); fetch(`/api/leads/${id}`, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((l) => l && setLead(l)); setActivityKey((k) => k + 1); }} />}
      <Link href="/crm/pipeline" className="max-md:hidden inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="w-4 h-4" /> Pipeline
      </Link>

      {/* Phone: who, where they are, and one-tap actions. The details below stay the same. */}
      <section className="md:hidden -mx-4 -mt-4 px-4 pt-[max(.5rem,env(safe-area-inset-top))] pb-1 space-y-4" aria-label={lead.name}>
        <div className="flex items-center justify-between">
          <button type="button" onClick={() => (history.length > 1 ? router.back() : router.push("/crm/pipeline"))} className="m-press -ml-2 inline-flex h-10 items-center gap-0.5 pr-2 text-[15px] font-medium text-indigo-600 dark:text-indigo-400"><ChevronLeft className="w-5 h-5" /> Back</button>
          <div className="flex items-center gap-1"><ShareInChat kind="lead" id={lead.id} />
            {isAdmin && <button type="button" onClick={remove} disabled={deleting} aria-label={w("Delete lead")} className="m-press grid size-10 place-items-center rounded-full text-muted-foreground">{deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-[18px] h-[18px]" />}</button>}
          </div>
        </div>
        <div className="flex flex-col items-center text-center">
          <div className="grid size-[72px] place-items-center rounded-full text-[28px] font-bold text-white shadow-[0_8px_20px_-8px_rgba(15,23,42,.45)]" style={{ backgroundColor: accent }} aria-hidden>{lead.name.charAt(0).toUpperCase()}</div>
          <h1 className="mt-3 font-heading text-[26px] font-extrabold leading-tight tracking-tight break-words">{lead.name}</h1>
          <p className="mt-0.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
            {lead.company && <span>{lead.company}</span>}
            <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded-full ${SOURCE_COLORS[lead.source] ?? SOURCE_COLORS.manual}`}>{SOURCE_LABELS[lead.source] ?? lead.source}</span>
            {packs.map((p) => p.leadHeader && <p.leadHeader key={p.id} lead={slotLead} />)}
          </p>
          <button type="button" onClick={() => setStageSheet(true)} className="m-press mt-3 inline-flex h-9 items-center gap-2 rounded-full border border-border/60 bg-card px-3.5 text-sm font-semibold">
            <span className="size-2.5 rounded-full" style={{ backgroundColor: stage?.type === "won" ? "#16a34a" : accent }} />{stage?.name ?? "No stage"}<ChevronRight className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {[
            lead.phone ? { label: "Call", icon: Phone, tone: "bg-indigo-600 text-white", href: `tel:${lead.phone}` } : null,
            convId ? { label: "WhatsApp", icon: MessageCircle, tone: "bg-green-600 text-white", onClick: () => { setTab("whatsapp"); setTimeout(() => document.getElementById("lead-tabs")?.scrollIntoView({ behavior: "smooth" }), 50); } }
              : digits ? { label: "WhatsApp", icon: MessageCircle, tone: "bg-green-600 text-white", href: `https://wa.me/${digits}` } : null,
            { label: "Follow-up", icon: CalendarClock, tone: overdue ? "bg-red-600 text-white" : "bg-card text-foreground border border-border/60", onClick: () => document.getElementById("follow-up")?.scrollIntoView({ behavior: "smooth", block: "start" }) },
            next ? { label: "Next stage", icon: ArrowRight, tone: "bg-card text-foreground border border-border/60", onClick: () => changeStage(next.id) }
              : { label: "Stage", icon: ArrowRight, tone: "bg-card text-foreground border border-border/60", onClick: () => setStageSheet(true) },
          ].filter((x): x is NonNullable<typeof x> => !!x).map((a) => {
            const inner = <><span className={`grid size-12 place-items-center rounded-full ${a.tone}`}><a.icon className="w-5 h-5" /></span><span className="text-xs font-semibold">{a.label}</span></>;
            return "href" in a && a.href
              ? <a key={a.label} href={a.href} target={a.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="m-press flex flex-col items-center gap-1.5">{inner}</a>
              : <button key={a.label} type="button" onClick={"onClick" in a ? a.onClick : undefined} className="m-press flex flex-col items-center gap-1.5">{inner}</button>;
          })}
        </div>
        <div className="phone-card grid grid-cols-3 divide-x divide-border/60 text-center">
          <div className="px-2 py-3 min-w-0">
            <p className="text-[11px] text-muted-foreground">Value</p>
            {editValue !== null ? (
              <input autoFocus inputMode="decimal" aria-label="Deal value" value={editValue} onChange={(e) => setEditValue(e.target.value.replace(/[^\d.]/g, ""))}
                onKeyDown={(e) => { if (e.key === "Enter") saveValue(); if (e.key === "Escape") setEditValue(null); }} onBlur={saveValue}
                className="mt-0.5 h-7 w-full rounded-md border bg-background px-1 text-center text-sm font-bold tabular-nums outline-none" />
            ) : <button type="button" onClick={() => setEditValue(String(lead.value || ""))} className="mt-0.5 block w-full truncate text-[15px] font-bold tabular-nums">{lead.value ? `₹${lead.value.toLocaleString("en-IN")}` : <span className="text-indigo-600 dark:text-indigo-400">Add</span>}</button>}
          </div>
          <div className="px-2 py-3 min-w-0">
            <p className="text-[11px] text-muted-foreground">Owner</p>
            <Dropdown size="sm" aria-label="Owner" value={lead.assignedTo ?? ""} onChange={changeOwner} placeholder={noOwner} menuWidth="content" className="!h-7 !border-0 !bg-transparent !px-0 !justify-center !text-[15px] !font-bold"
              options={[{ value: "", label: noOwner }, ...team.filter((t) => t.canAssign !== false || t.id === lead.assignedTo).map((t) => ({ value: t.id, label: t.name.split(" ")[0] }))]} />
          </div>
          <a href="#follow-up" className="px-2 py-3 min-w-0">
            <p className="text-[11px] text-muted-foreground">Follow-up</p>
            <p className={`mt-0.5 truncate text-[15px] font-bold ${overdue ? "text-red-600 dark:text-red-400" : follow ? "" : "text-indigo-600 dark:text-indigo-400"}`}>{follow ? formatDue(follow, { withDate: true }) : "Set"}</p>
          </a>
        </div>
        {canBill && (
          <div className={`grid gap-2 ${canQuote ? "grid-cols-2" : "grid-cols-1"}`}>
            {(canQuote ? ["quote", "invoice"] as const : ["invoice"] as const).map((k) => features?.quickInvoice
              ? <button key={k} type="button" onClick={() => setQuick(k)} className="m-press flex h-11 items-center justify-center gap-2 rounded-2xl border border-border/60 bg-card text-sm font-semibold">{k === "quote" ? <FileText className="w-4 h-4 text-muted-foreground" /> : <ReceiptText className="w-4 h-4 text-muted-foreground" />}{k === "quote" ? "Quote" : "Invoice"}</button>
              : <Link key={k} href={`/invoicing/invoices/new?type=${k}&leadId=${lead.id}`} className="m-press flex h-11 items-center justify-center gap-2 rounded-2xl border border-border/60 bg-card text-sm font-semibold">{k === "quote" ? <FileText className="w-4 h-4 text-muted-foreground" /> : <ReceiptText className="w-4 h-4 text-muted-foreground" />}{k === "quote" ? "Quote" : "Invoice"}</Link>)}
          </div>
        )}
      </section>
      {stageSheet && (
        <PhoneSheet title="Move to stage" onClose={() => setStageSheet(false)}>
          <div className="space-y-3 pb-2">
            <div className="m-list">
              {openStages.map((st) => (
                <button key={st.id} type="button" className="m-row w-full text-left" onClick={() => { setStageSheet(false); void changeStage(st.id); }}>
                  <span className="size-2.5 rounded-full" style={{ backgroundColor: st.color }} /><span className="flex-1">{st.name}</span>{st.id === lead.stageId && <Check className="w-4 h-4 text-indigo-600" />}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {wonStage && <button type="button" onClick={() => { setStageSheet(false); void changeStage(wonStage.id); }} className="m-press flex h-12 items-center justify-center gap-2 rounded-2xl bg-green-600 font-semibold text-white"><Trophy className="w-4 h-4" /> Won</button>}
              {lostStage && <button type="button" onClick={() => { setStageSheet(false); void changeStage(lostStage.id); }} className="m-press flex h-12 items-center justify-center gap-2 rounded-2xl border border-border/60 bg-card font-semibold text-red-600 dark:text-red-400"><XCircle className="w-4 h-4" /> Lost</button>}
            </div>
          </div>
        </PhoneSheet>
      )}
      {quick && phone && (
        <div>
          <QuickInvoice type={quick} lead={{ id: lead.id, name: lead.name, company: lead.company, phone: lead.phone, email: lead.email, branchId: (lead.branchId as string | null | undefined) ?? null, contactId: (lead as { contactId?: string | null }).contactId ?? null }}
            onClose={() => setQuick(null)} onChanged={() => { setActivityKey((k) => k + 1); window.dispatchEvent(new Event("repair:changed")); }}
            prefill={async () => { for (const p of packs) { const b = await p.billing?.(lead.id); if (b?.lines.length) return b; } return null; }} />
        </div>
      )}

      {/* Who, where in the pipeline, and the numbers that matter */}
      <header className="max-md:hidden rounded-2xl border bg-card overflow-hidden">
        <div className="h-1" style={{ backgroundColor: accent }} />
        <div className="p-4 md:p-5 space-y-5">
          <div className="flex flex-wrap items-start gap-4 max-sm:flex-col max-sm:items-center max-sm:text-center">
            <div className="w-14 h-14 rounded-2xl grid place-items-center shrink-0 text-white text-xl font-bold max-sm:w-16 max-sm:h-16 max-sm:rounded-full max-sm:text-2xl" style={{ backgroundColor: accent }} aria-hidden>
              {lead.name.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1 basis-60 max-sm:basis-auto max-sm:w-full">
              <h1 className="text-xl md:text-2xl font-bold leading-tight break-words max-sm:text-[26px] max-sm:font-extrabold">{lead.name}</h1>
              <div className="mt-1 flex items-center gap-x-2 gap-y-1 text-sm text-muted-foreground flex-wrap max-sm:justify-center">
                {lead.company && <span className="inline-flex items-center gap-1"><Building2 className="w-3.5 h-3.5" />{lead.company}</span>}
                <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded-full ${SOURCE_COLORS[lead.source] ?? SOURCE_COLORS.manual}`}>{SOURCE_LABELS[lead.source] ?? lead.source}</span>
                <span>Added {new Date(lead.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}, {new Date(lead.createdAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</span>
                {packs.map((p) => p.leadHeader && <p.leadHeader key={p.id} lead={slotLead} />)}
              </div>
              {tags.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5 max-sm:justify-center">{tags.map((t) => <span key={t} className="rounded-md bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-xs font-medium px-2 py-0.5">{t}</span>)}</div>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap max-sm:grid max-sm:w-full max-sm:grid-cols-4">
              {lead.phone && <a href={`tel:${lead.phone}`} className={tile}><Phone className="w-4 h-4 text-indigo-600" /> <span>Call</span></a>}
              {convId && <button type="button" onClick={() => setTab("whatsapp")} className={tile}><MessageCircle className="w-4 h-4 text-green-600" /> <span>WhatsApp</span></button>}
              {lead.email && <button type="button" onClick={() => { setMailTo(null); setTab("email"); }} className={tile}><Mail className="w-4 h-4 text-indigo-600" /> <span>Email</span></button>}
              {canMeet && <Link href={`/calendar?new=1&leadId=${lead.id}${(lead as { contactId?: string | null }).contactId ? `&contactId=${(lead as { contactId?: string | null }).contactId}` : ""}&title=${encodeURIComponent(`Meeting with ${lead.name}`)}&guestName=${encodeURIComponent(lead.name)}${lead.email ? `&guestEmail=${encodeURIComponent(lead.email)}` : ""}${lead.phone ? `&guestPhone=${encodeURIComponent(lead.phone)}` : ""}`} className={tile}><CalendarPlus className="w-4 h-4 text-cyan-600" /> <span>Meeting</span></Link>}
              {canBill && (
                <>
                  {features?.quickInvoice ? <>
                    {canQuote && <button type="button" onClick={() => setQuick("quote")} className={tile}><FileText className="w-4 h-4 text-muted-foreground" /> <span>Quote</span></button>}
                    <button type="button" onClick={() => setQuick("invoice")} className={tile}><ReceiptText className="w-4 h-4 text-muted-foreground" /> <span>Invoice</span></button>
                  </> : <>
                    {canQuote && <Link href={`/invoicing/invoices/new?type=quote&leadId=${lead.id}`} className={tile}><FileText className="w-4 h-4 text-muted-foreground" /> <span>Quote</span></Link>}
                    <Link href={`/invoicing/invoices/new?type=invoice&leadId=${lead.id}`} className={tile}><ReceiptText className="w-4 h-4 text-muted-foreground" /> <span>Invoice</span></Link>
                  </>}
                </>
              )}
              {quick && !phone && (
                <QuickInvoice type={quick} lead={{ id: lead.id, name: lead.name, company: lead.company, phone: lead.phone, email: lead.email, branchId: (lead.branchId as string | null | undefined) ?? null, contactId: (lead as { contactId?: string | null }).contactId ?? null }}
                  onClose={() => setQuick(null)} onChanged={() => { setActivityKey((k) => k + 1); window.dispatchEvent(new Event("repair:changed")); }}
                  prefill={async () => { for (const p of packs) { const b = await p.billing?.(lead.id); if (b?.lines.length) return b; } return null; }} />
              )}
              <div className="flex items-center gap-2 max-sm:col-span-4 max-sm:justify-center">
              <ShareInChat kind="lead" id={lead.id} />
              {isAdmin && (
                <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-red-500" onClick={remove} disabled={deleting} aria-label={w("Delete lead")} title={w("Delete lead")}>
                  {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                </Button>
              )}
              </div>
            </div>
          </div>

          {/* Stage: current stage, a one-click "next", won / lost, and a progress bar that works with any number of stages */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-full sm:w-60">
                <Dropdown aria-label="Stage" value={lead.stageId} onChange={changeStage} menuWidth="content"
                  options={stages.map((st) => ({ value: st.id, label: st.name, color: st.color }))} />
              </div>
              {next && (
                <button type="button" onClick={() => changeStage(next.id)} className={`${btn} h-10 max-w-full min-w-0`} title={`Move to ${next.name}`}>
                  <span className="text-muted-foreground shrink-0">Next:</span> <span className="truncate">{next.name}</span> <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              )}
              <span className="hidden sm:block flex-1" />
              {wonStage && (
                <button type="button" onClick={() => changeStage(wonStage.id)} aria-pressed={stage?.type === "won"}
                  className={`inline-flex items-center gap-1.5 h-10 px-4 rounded-lg text-sm font-semibold transition-colors ${stage?.type === "won" ? "bg-green-600 text-white" : "border border-green-300 text-green-700 hover:bg-green-50 dark:border-green-800 dark:text-green-400 dark:hover:bg-green-950"}`}>
                  <Trophy className="w-4 h-4" /> {stage?.type === "won" ? "Won" : "Mark won"}
                </button>
              )}
              {lostStage && (
                <button type="button" onClick={() => changeStage(lostStage.id)} aria-pressed={stage?.type === "lost"}
                  className={`inline-flex items-center gap-1.5 h-10 px-4 rounded-lg text-sm font-semibold transition-colors ${stage?.type === "lost" ? "bg-red-600 text-white" : "border text-muted-foreground hover:text-red-600 hover:border-red-300"}`}>
                  <XCircle className="w-4 h-4" /> {stage?.type === "lost" ? "Lost" : "Mark lost"}
                </button>
              )}
            </div>
            {openStages.length > 1 && (
              <div className="flex items-center gap-3">
                <div className="flex flex-1 gap-1">
                  {openStages.map((s, i) => {
                    const filled = stage?.type === "won" || (!closed && i <= curIdx);
                    return (
                      <button key={s.id} type="button" onClick={() => changeStage(s.id)} title={`${s.name}${s.id === lead.stageId ? " (current)" : ""}`} aria-label={`Move to ${s.name}`}
                        className="group flex-1 py-1.5">
                        <span className={`block h-1.5 rounded-full transition-colors ${filled ? "" : "bg-muted group-hover:bg-muted-foreground/30"}`}
                          style={filled ? { backgroundColor: stage?.type === "won" ? "#16a34a" : s.color } : undefined} />
                      </button>
                    );
                  })}
                </div>
                <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                  {stage?.type === "won" ? "Won" : stage?.type === "lost" ? "Closed" : curIdx >= 0 ? `Step ${curIdx + 1} of ${openStages.length}` : ""}
                </span>
              </div>
            )}
          </div>
          {stage?.type === "lost" && (
            <p className="-mt-2 text-sm text-muted-foreground">Lost because: <button onClick={() => setAskLost(true)} className="text-foreground hover:underline">{String(lead.lostReason || "") || "not recorded, add a reason"}</button></p>
          )}

          <dl className={`grid grid-cols-2 gap-2 ${branches.length > 0 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
            <div className="rounded-xl bg-muted/50 px-3 py-2.5 min-w-0">
              <dt className="text-[11px] text-muted-foreground flex items-center gap-1"><IndianRupee className="w-3 h-3" /> Deal value</dt>
              {editValue !== null ? (
                <dd className="flex items-center gap-1 mt-0.5">
                  <input autoFocus inputMode="decimal" aria-label="Deal value" value={editValue} onChange={(e) => setEditValue(e.target.value.replace(/[^\d.]/g, ""))}
                    onKeyDown={(e) => { if (e.key === "Enter") saveValue(); if (e.key === "Escape") setEditValue(null); }} onBlur={saveValue}
                    className="w-full h-8 rounded-md border bg-background px-2 text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                </dd>
              ) : (
                <dd><button type="button" onClick={() => setEditValue(String(lead.value || ""))} title="Change the deal value" className="text-lg font-bold tabular-nums hover:text-indigo-600">₹{(lead.value ?? 0).toLocaleString("en-IN")}</button></dd>
              )}
            </div>
            <div className="rounded-xl bg-muted/50 px-3 py-2.5 min-w-0">
              <dt className="text-[11px] text-muted-foreground flex items-center gap-1"><UserRound className="w-3 h-3" /> Owner</dt>
              <dd className="mt-0.5"><Dropdown size="sm" aria-label="Owner" value={lead.assignedTo ?? ""} onChange={changeOwner} placeholder={noOwner} menuWidth="content"
                options={[{ value: "", label: noOwner }, ...team.filter((t) => t.canAssign !== false || t.id === lead.assignedTo).map((t) => ({ value: t.id, label: t.name }))]} /></dd>
              {multiOwner && lead.assignedTo && (
                <dd className="mt-1.5 flex flex-wrap items-center gap-1">
                  {coOwners.map((uid) => {
                    const n = team.find((t) => t.id === uid)?.name ?? "Former teammate";
                    return (
                      <span key={uid} className="inline-flex items-center gap-1 rounded-full bg-background border pl-2 pr-1 py-0.5 text-xs">
                        <span className="truncate max-w-28">{n}</span>
                        <button type="button" onClick={() => void setCoOwners(coOwners.filter((x) => x !== uid))} aria-label={`Remove ${n} as owner`} title="Remove" className="rounded-full p-0.5 text-muted-foreground hover:text-foreground hover:bg-muted"><X className="w-3 h-3" /></button>
                      </span>
                    );
                  })}
                  {team.some((t) => t.id !== lead.assignedTo && !coOwners.includes(t.id)) && (
                    <Dropdown size="sm" aria-label="Add an owner" value="" placeholder="+ Add owner" menuWidth="content" className="!w-auto !h-6 !px-2 !text-xs !border-dashed"
                      onChange={(v) => v && void setCoOwners([...coOwners, v])}
                      options={team.filter((t) => t.id !== lead.assignedTo && !coOwners.includes(t.id)).map((t) => ({ value: t.id, label: t.name }))} />
                  )}
                </dd>
              )}
            </div>
            {branches.length > 0 && (
              <div className="rounded-xl bg-muted/50 px-3 py-2.5 min-w-0">
                <dt className="text-[11px] text-muted-foreground flex items-center gap-1"><MapPin className="w-3 h-3" /> Branch</dt>
                <dd className="mt-0.5"><Dropdown size="sm" aria-label="Branch" value={String(lead.branchId ?? "")} onChange={(v) => void changeBranch(v)} placeholder="No branch" menuWidth="content"
                  options={[{ value: "", label: "No branch" }, ...branches.map((b) => ({ value: b.id, label: b.name }))]} /></dd>
              </div>
            )}
            <div className="rounded-xl bg-muted/50 px-3 py-2.5 min-w-0">
              <dt className="text-[11px] text-muted-foreground flex items-center gap-1"><CalendarClock className="w-3 h-3" /> Next follow-up</dt>
              <dd><a href="#follow-up" className={`text-sm font-semibold hover:underline ${overdue ? "text-red-600" : follow ? "" : "text-muted-foreground font-medium"}`}>{follow ? `${overdue ? "Overdue · " : ""}${formatDue(follow)}` : "Not set"}</a></dd>
            </div>
            <div className="rounded-xl bg-muted/50 px-3 py-2.5 min-w-0">
              <dt className="text-[11px] text-muted-foreground flex items-center gap-1"><Clock className="w-3 h-3" /> In pipeline</dt>
              <dd className="text-sm font-semibold">{days === 0 ? "Since today" : `${days} day${days === 1 ? "" : "s"}`}</dd>
            </div>
          </dl>
        </div>
      </header>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {dupes.length > 0 && (
        <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 p-3 text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
          <Copy className="w-4 h-4 text-amber-600 shrink-0" />
          <span className="font-medium">Possible duplicate:</span>
          {dupes.map((d) => (
            <span key={d.id} className="inline-flex items-center gap-2">
              <Link href={`/crm/leads/${d.id}`} className="text-indigo-600 hover:underline">{d.name}</Link>
              {isAdmin && <button onClick={() => mergeInto(d.id)} disabled={merging} className="text-xs underline text-muted-foreground hover:text-foreground">Merge into it</button>}
            </span>
          ))}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)] items-start">
        {/* Left: who they are */}
        <div className="space-y-4 min-w-0">
          <Card title="Contact" icon={UserRound} action={!editing && <button onClick={startEdit} className="text-xs font-medium text-indigo-600 hover:underline inline-flex items-center gap-1"><Pencil className="w-3 h-3" /> Edit</button>}>
            {editing ? (
              <div className="space-y-3">
                {([["name", "Name"], ["company", "Company"], ["phone", "Phone"], ["email", "Email"], ["address", "Street address"]] as const).map(([k, label]) => (
                  <div key={k} className="space-y-1.5">
                    <Label htmlFor={`e-${k}`}>{label}</Label>
                    <div className="flex items-center gap-1.5">
                      <Input id={`e-${k}`} type={k === "email" ? "email" : k === "phone" ? "tel" : "text"} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
                      {(k === "phone" || k === "email") && <LabelSelect value={labels[k]} onChange={(v) => setLabels({ ...labels, [k]: v })} />}
                    </div>
                    {(k === "phone" || k === "email") && (
                      <ExtraList kind={k} values={k === "phone" ? extraPhones : extraEmails} onChange={k === "phone" ? setExtraPhones : setExtraEmails} />
                    )}
                  </div>
                ))}
                <div className="grid grid-cols-3 gap-2">
                  {([["city", "City"], ["state", "State"], ["zip", "PIN"]] as const).map(([k, label]) => (
                    <div key={k} className="space-y-1.5 min-w-0"><Label htmlFor={`e-${k}`}>{label}</Label><Input id={`e-${k}`} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></div>
                  ))}
                </div>
                <div className="space-y-1.5"><Label htmlFor="e-value">Deal value (₹)</Label><Input id="e-value" inputMode="decimal" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value.replace(/[^\d.]/g, "") })} /></div>
                <div className="flex gap-2 pt-1">
                  <Button variant="outline" className="flex-1" onClick={() => setEditing(false)}>Cancel</Button>
                  <Button className="flex-1 bg-indigo-600 hover:bg-indigo-700 gap-1.5" onClick={saveEdit} disabled={saving}>
                    {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><Check className="w-3.5 h-3.5" /> Save</>}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-1 text-sm -mx-2">
                {lead.phone && (
                  <Row icon={Phone} copy={lead.phone}>
                    <a href={`tel:${lead.phone}`} className="hover:underline">{lead.phone}</a><Tag label={lead.phoneLabel} />
                    {digits && <span className="ml-2 align-middle"><WhatsAppMenu lead={lead as never} digits={digits} onSent={() => { void refreshCounts(); }} /></span>}
                  </Row>
                )}
                {parseEntries(lead.extraPhones).map(({ v: p, label }) => {
                  const dg = p.replace(/\D/g, "");
                  return (
                    <Row key={p} icon={Phone} copy={p}>
                      <a href={`tel:${p}`} className="hover:underline">{p}</a><Tag label={label} />
                      {dg && <span className="ml-2 align-middle"><WhatsAppMenu lead={lead as never} digits={dg} onSent={() => { void refreshCounts(); }} /></span>}
                    </Row>
                  );
                })}
                {lead.email && <Row icon={Mail} copy={lead.email}><button type="button" onClick={() => { setMailTo(null); setTab("email"); }} title="Send an email" className="hover:underline break-all text-left">{lead.email}</button><Tag label={lead.emailLabel} /></Row>}
                {parseEntries(lead.extraEmails).map(({ v: m, label }) => (
                  <Row key={m} icon={Mail} copy={m}><button type="button" onClick={() => { setMailTo(m); setTab("email"); }} title="Send an email" className="hover:underline break-all text-left">{m}</button><Tag label={label} /></Row>
                ))}
                {lead.company && <Row icon={Building2}>{lead.company}</Row>}
                {(() => {
                  const area = [lead.city, lead.state, lead.zip, lead.country].map((x) => String(x ?? "").trim()).filter(Boolean).join(", ");
                  const street = String(lead.address ?? "").trim();
                  // Imported addresses often already end with the city/PIN: don't print it twice
                  const lines = [street, area && !street.toLowerCase().includes(String(lead.zip ?? "~~").toLowerCase()) ? area : ""].filter(Boolean);
                  if (!lines.length && area) lines.push(area);
                  const q = encodeURIComponent([street, area].filter(Boolean).join(", "));
                  return lines.length > 0 ? <Row icon={MapPin} copy={[street, area].filter(Boolean).join(", ")}><span className="whitespace-pre-wrap break-words">{lines.join("\n")}</span><a href={`https://www.google.com/maps/search/?api=1&query=${q}`} target="_blank" rel="noreferrer" className="block text-xs text-indigo-600 hover:underline mt-0.5">Open in Maps</a></Row> : null;
                })()}
                {!lead.phone && !lead.email && !lead.address && !lead.city && <p className="px-2 text-muted-foreground">No phone or email yet. <button onClick={startEdit} className="text-indigo-600 hover:underline">Add them</button></p>}
              </div>
            )}
          </Card>

          <Card title="Follow-up" icon={CalendarClock} id="follow-up">
            <DateTimeField label="Follow-up" value={follow} onChange={setFollowUp} />
            {overdue && <p className="mt-2 text-xs text-red-600">Overdue. It shows on your Today page.</p>}
            {!!follow && !overdue && <p className="mt-2 text-xs text-muted-foreground">You&apos;ll get a reminder at {formatDue(follow)}.</p>}
            {!!follow && <button type="button" onClick={() => setFollowUp("")} className="mt-1 text-xs text-muted-foreground hover:text-red-600">Clear follow-up</button>}
          </Card>

          <Card title="Tags" icon={TagIcon}>
            <TagEditor tags={tags} onChange={async (t) => { try { await patch({ tags: t }); } catch (e) { setError(e instanceof Error ? e.message : "Could not save tags"); } }} />
          </Card>

          <LeadTracking card lead={lead} note={adCost && <LeadAdCost cost={adCost} />} />
        </div>

        {/* Right: work on the lead (on a phone it comes first: what you do next matters more than the address) */}
        <section className="rounded-2xl border bg-card min-w-0 overflow-hidden max-lg:order-first">
          <div role="tablist" id="lead-tabs" className="scroll-mt-4 flex overflow-x-auto border-b px-2 [scrollbar-width:none] max-sm:m-2 max-sm:mb-0 max-sm:gap-1 max-sm:rounded-xl max-sm:border-0 max-sm:bg-muted max-sm:p-1">
            {tabs.map((t) => (
              <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-3 text-sm font-medium border-b-2 -mb-px transition-colors max-sm:mb-0 max-sm:rounded-lg max-sm:border-b-0 max-sm:px-3 max-sm:py-2 ${tab === t.key ? "border-indigo-600 text-foreground max-sm:bg-background max-sm:shadow-sm" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
                <t.icon className="w-4 h-4" />{t.label}
                {!!t.count && <span className="text-[11px] bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 px-1.5 rounded-full tabular-nums">{t.count}</span>}
              </button>
            ))}
          </div>
          <div key={tab} className="p-4 md:p-5 fade-in-fast">
            {tab === "activity" && <LeadAi leadId={id} phone={digits || undefined} className="mb-4" />}
            {tab === "activity" && <LeadActivity leadId={id} refreshKey={activityKey} />}
            {tab === "details" && <LeadCustomFields layout="tab" lead={lead} onSaved={(u) => setLead(u as FullLead)} />}
            {tab === "whatsapp" && convId && (
              <div className="flex flex-col h-[max(420px,min(620px,calc(100vh-240px)))] rounded-lg border overflow-hidden"><ChatPanel conversationId={convId} compact /></div>
            )}
            {tab === "email" && lead.email && <LeadEmail key={mailTo ?? lead.email} leadId={id} email={mailTo ?? lead.email} name={lead.name} onSent={() => setActivityKey((k) => k + 1)} />}
            {tab === "tasks" && <LeadTasks leadId={id} onChanged={refreshCounts} />}
            {tab === "files" && <LeadFiles leadId={id} onChanged={refreshCounts} />}
            {packTabs.filter((t) => t.key === tab).map((t) => <t.Component key={t.key} lead={slotLead} onChanged={() => setActivityKey((k) => k + 1)} />)}
          </div>
        </section>
      </div>
    </div>
  );
}

function Card({ title, icon: Icon, action, children, id }: { title: string; icon: React.ComponentType<{ className?: string }>; action?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="rounded-2xl border bg-card p-4 scroll-mt-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-semibold inline-flex items-center gap-2"><Icon className="w-4 h-4 text-indigo-600" /> {title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Add tags with Enter or a comma; remove with ×. Saves straight away. */
function TagEditor({ tags, onChange }: { tags: string[]; onChange: (t: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const next = [...tags];
    for (const p of raw.split(",").map((x) => x.trim().replace(/\s+/g, " ").slice(0, 30)).filter(Boolean)) if (!next.some((x) => x.toLowerCase() === p.toLowerCase()) && next.length < 12) next.push(p);
    setDraft("");
    if (next.length !== tags.length) onChange(next);
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tags.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-md bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-xs font-medium pl-2 pr-1 py-0.5">
          {t}<button type="button" onClick={() => onChange(tags.filter((x) => x !== t))} aria-label={`Remove tag ${t}`} className="rounded p-0.5 hover:bg-indigo-100 dark:hover:bg-indigo-900"><X className="w-3 h-3" /></button>
        </span>
      ))}
      <input aria-label="Add a tag" value={draft} onChange={(e) => (e.target.value.endsWith(",") ? add(e.target.value) : setDraft(e.target.value))}
        onKeyDown={(e) => { if (e.key === "Enter" && draft.trim()) { e.preventDefault(); add(draft); } }} onBlur={() => draft.trim() && add(draft)}
        placeholder={tags.length ? "Add…" : "Hot, Repeat buyer… (Enter to add)"} className="flex-1 min-w-28 h-7 bg-transparent text-sm outline-none px-1 placeholder:text-muted-foreground/70" />
    </div>
  );
}

function Row({ icon: Icon, children, copy }: { icon: React.ComponentType<{ className?: string }>; children: React.ReactNode; copy?: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="group flex items-start gap-3 min-w-0 rounded-lg px-2 py-1.5 hover:bg-muted/50">
      <Icon className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
      <div className="min-w-0 flex-1">{children}</div>
      {copy && (
        <button type="button" aria-label="Copy" title="Copy" onClick={() => { navigator.clipboard?.writeText(copy).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); }).catch(() => {}); }}
          className="shrink-0 p-1 rounded text-muted-foreground opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-foreground">
          {done ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
      )}
    </div>
  );
}


function LabelSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <SelectField value={value} onChange={(e) => onChange(e.target.value)} aria-label="Type" className="h-9 shrink-0 rounded-lg border bg-background px-2 text-sm">
      <option value="">Type</option>
      {LABELS.map((l) => <option key={l} value={l}>{l}</option>)}
    </SelectField>
  );
}

function Tag({ label }: { label?: string | null }) {
  return label ? <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground align-middle">{label}</span> : null;
}

/** Extra phone numbers or email addresses under the main field, each with a type, add and remove. */
function ExtraList({ kind, values, onChange }: { kind: "phone" | "email"; values: Entry[]; onChange: (v: Entry[]) => void }) {
  const noun = kind === "phone" ? "number" : "email";
  const set = (i: number, patch: Partial<Entry>) => onChange(values.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-1.5">
      {values.map((e, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <Input type={kind === "email" ? "email" : "tel"} value={e.v} placeholder={kind === "phone" ? "Another number" : "Another email"} aria-label={`Extra ${noun} ${i + 1}`}
            onChange={(ev) => set(i, { v: ev.target.value })} />
          <LabelSelect value={e.label ?? ""} onChange={(l) => set(i, { label: l || undefined })} />
          <button type="button" onClick={() => onChange(values.filter((_, j) => j !== i))} aria-label={`Remove ${noun}`} className="p-2 rounded-lg text-muted-foreground hover:bg-muted hover:text-red-600"><X className="w-4 h-4" /></button>
        </div>
      ))}
      {values.length < 10 && (
        <button type="button" onClick={() => onChange([...values, { v: "" }])} className="text-xs text-indigo-600 hover:underline inline-flex items-center gap-1"><Plus className="w-3 h-3" /> Add another {noun}</button>
      )}
    </div>
  );
}
