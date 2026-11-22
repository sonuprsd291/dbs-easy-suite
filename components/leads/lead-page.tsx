"use client";

import { celebrate } from "@/lib/celebrate";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ShareInChat } from "@/components/team-chat/share-in-chat";
import { useRouter } from "next/navigation";
import { FileText, ArrowLeft, CalendarClock, Check, Copy, IndianRupee, Loader2, Mail, MessageSquare, Pencil, Phone, Building2, MapPin, Trash2, Plus, X } from "lucide-react";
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
import { LeadCustomFields } from "@/components/pipeline/lead-custom-fields";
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
import { DateTimeField, formatDue } from "@/components/ui/datetime-field";

type FullLead = Record<string, unknown> & {
  id: string; name: string; company: string | null; phone: string | null; email: string | null;
  value: number; source: "meta" | "google" | "whatsapp" | "form" | "manual"; stageId: string; createdAt: string;
  custom?: string | null; notes?: string | null; assignedTo?: string | null; extraPhones?: string | null; extraEmails?: string | null; phoneLabel?: string | null; emailLabel?: string | null;
};
type StageRow = { id: string; name: string; color: string; type?: string };
type Dup = { id: string; name: string; phone: string | null; email: string | null };
type Tab = "activity" | "whatsapp" | "email" | "tasks" | "files";

export function LeadPage({ id }: { id: string }) {
  const router = useRouter();
  const { isAdmin } = useCurrentUser();
  const { modules } = usePublicConfig();
  const [lead, setLead] = useState<FullLead | null>(null);
  const [stages, setStages] = useState<StageRow[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");
  const [tab, setTab] = useState<Tab>("activity");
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
    const [t, f] = await Promise.all([
      fetch(`/api/tasks?leadId=${id}&status=open`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).catch(() => []),
      fetch(`/api/leads/${id}/attachments`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).catch(() => []),
    ]);
    setCounts({ tasks: t.length, files: f.length });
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

  const team = useTeam();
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
    } catch (e) { setError(e instanceof Error ? e.message : "Could not move lead"); }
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

  async function setFollowUp(v: string) {
    setError("");
    try { await patch({ nextFollowUpAt: v || null }); setActivityKey((k) => k + 1); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not save"); }
  }

  async function mergeInto(otherId: string) {
    if (!confirm("Merge this lead into the other one? Notes, tasks, files and chats move over, and this lead is removed.")) return;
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
    else { setError("Could not delete lead"); setDeleting(false); }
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
        <p className="font-medium">Lead not found</p>
        <p className="text-sm text-muted-foreground">It may have been deleted.</p>
        <Link href="/crm/pipeline" className="text-sm text-indigo-600 hover:underline">Back to pipeline</Link>
      </div>
    );
  }

  const stage = stages.find((s) => s.id === lead.stageId);
  const digits = (lead.phone || "").replace(/\D/g, "");
  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "activity", label: "Activity" },
    ...(convId ? [{ key: "whatsapp" as Tab, label: "WhatsApp" }] : []),
    ...(lead.email ? [{ key: "email" as Tab, label: "Email" }] : []),
    { key: "tasks", label: "Tasks", count: counts.tasks },
    { key: "files", label: "Files", count: counts.files },
  ];

  return shell(
    <div className="max-w-6xl mx-auto p-4 md:p-6">
      {askLost && <LostReasonPrompt leadId={id} leadName={lead.name} onDone={() => { setAskLost(false); fetch(`/api/leads/${id}`, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((l) => l && setLead(l)); setActivityKey((k) => k + 1); }} />}
      <Link href="/crm/pipeline" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-4">
        <ArrowLeft className="w-4 h-4" /> Pipeline
      </Link>

      <header className="flex flex-wrap items-center gap-3 mb-6">
        <div className="w-12 h-12 rounded-full bg-indigo-100 dark:bg-indigo-900 flex items-center justify-center shrink-0">
          <span className="text-indigo-700 dark:text-indigo-300 text-lg font-bold">{lead.name.charAt(0).toUpperCase()}</span>
        </div>
        <div className="min-w-0 mr-auto">
          <h1 className="text-xl font-semibold truncate">{lead.name}</h1>
          <div className="flex items-center gap-2 text-sm text-muted-foreground flex-wrap">
            {lead.company && <span>{lead.company}</span>}
            <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded-full ${SOURCE_COLORS[lead.source] ?? SOURCE_COLORS.manual}`}>{SOURCE_LABELS[lead.source] ?? lead.source}</span>
            <span>Added {new Date(lead.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</span>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <ShareInChat kind="lead" id={lead.id} />
          {moduleOn(modules, "invoice") && (
            <>
              <Link href={`/invoicing/invoices/new?type=quote&leadId=${lead.id}`} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted"><FileText className="w-4 h-4" /> Quote</Link>
              <Link href={`/invoicing/invoices/new?type=invoice&leadId=${lead.id}`} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted"><FileText className="w-4 h-4" /> Invoice</Link>
            </>
          )}
          <div className="w-44">
            <Dropdown aria-label="Owner" value={lead.assignedTo ?? ""} onChange={changeOwner} placeholder="Unassigned"
              options={[{ value: "", label: "Unassigned" }, ...team.map((t) => ({ value: t.id, label: t.name }))]} />
          </div>
          <div className="w-44">
            <Dropdown aria-label="Stage" value={lead.stageId} onChange={changeStage}
              options={stages.map((st) => ({ value: st.id, label: st.name, color: st.color }))} />
          </div>
          {isAdmin && (
            <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-red-500" onClick={remove} disabled={deleting} aria-label="Delete lead">
              {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
            </Button>
          )}
        </div>
      </header>
      {error && <p className="text-sm text-red-500 mb-4">{error}</p>}
      {dupes.length > 0 && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 p-3 text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
          <Copy className="w-4 h-4 text-amber-600 shrink-0" />
          <span>Possible duplicate:</span>
          {dupes.map((d) => (
            <span key={d.id} className="inline-flex items-center gap-2">
              <Link href={`/crm/leads/${d.id}`} className="text-indigo-600 hover:underline">{d.name}</Link>
              {isAdmin && <button onClick={() => mergeInto(d.id)} disabled={merging} className="text-xs underline text-muted-foreground hover:text-foreground">Merge into it</button>}
            </span>
          ))}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[22rem_1fr] items-start">
        {/* Left: who they are */}
        <div className="space-y-5 min-w-0">
          <section className="rounded-xl border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Contact</h2>
              {!editing && (
                <button onClick={startEdit} className="text-xs text-indigo-600 hover:underline inline-flex items-center gap-1"><Pencil className="w-3 h-3" /> Edit</button>
              )}
            </div>
            {editing ? (
              <div className="space-y-3">
                {([["name", "Name"], ["company", "Company"], ["phone", "Phone"], ["email", "Email"], ["address", "Address"], ["city", "City"], ["state", "State"], ["zip", "PIN / ZIP"], ["value", "Deal value (₹)"]] as const).map(([k, label]) => (
                  <div key={k} className="space-y-1.5">
                    <Label>{label}</Label>
                    <div className="flex items-center gap-1.5">
                      <Input type={k === "value" ? "number" : k === "email" ? "email" : "text"} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
                      {(k === "phone" || k === "email") && <LabelSelect value={labels[k]} onChange={(v) => setLabels({ ...labels, [k]: v })} />}
                    </div>
                    {(k === "phone" || k === "email") && (
                      <ExtraList kind={k} values={k === "phone" ? extraPhones : extraEmails} onChange={k === "phone" ? setExtraPhones : setExtraEmails} />
                    )}
                  </div>
                ))}
                <div className="flex gap-2 pt-1">
                  <Button variant="outline" className="flex-1" onClick={() => setEditing(false)}>Cancel</Button>
                  <Button className="flex-1 bg-indigo-600 hover:bg-indigo-700 gap-1.5" onClick={saveEdit} disabled={saving}>
                    {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><Check className="w-3.5 h-3.5" /> Save</>}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5 text-sm">
                <Row icon={IndianRupee}><span className="font-semibold">₹{(lead.value ?? 0).toLocaleString("en-IN")}</span></Row>
                {lead.company && <Row icon={Building2}>{lead.company}</Row>}
                {lead.phone && (
                  <Row icon={Phone}>
                    <a href={`tel:${lead.phone}`} className="hover:underline">{lead.phone}</a><Tag label={lead.phoneLabel} />
                    {digits && <WhatsAppMenu lead={lead as never} digits={digits} onSent={() => { void refreshCounts(); }} />}
                  </Row>
                )}
                {parseEntries(lead.extraPhones).map(({ v: p, label }) => {
                  const dg = p.replace(/\D/g, "");
                  return (
                    <Row key={p} icon={Phone}>
                      <a href={`tel:${p}`} className="hover:underline">{p}</a><Tag label={label} />
                      {dg && <WhatsAppMenu lead={lead as never} digits={dg} onSent={() => { void refreshCounts(); }} />}
                    </Row>
                  );
                })}
                {lead.email && <Row icon={Mail}><button type="button" onClick={() => { setMailTo(null); setTab("email"); }} title="Send an email" className="hover:underline break-all text-left">{lead.email}</button><Tag label={lead.emailLabel} /></Row>}
                {parseEntries(lead.extraEmails).map(({ v: m, label }) => (
                  <Row key={m} icon={Mail}><button type="button" onClick={() => { setMailTo(m); setTab("email"); }} title="Send an email" className="hover:underline break-all text-left">{m}</button><Tag label={label} /></Row>
                ))}
                {(() => {
                  const area = [lead.city, lead.state, lead.zip, lead.country].map((x) => String(x ?? "").trim()).filter(Boolean).join(", ");
                  const lines = [String(lead.address ?? "").trim(), area].filter(Boolean);
                  return lines.length > 0 ? <Row icon={MapPin}><span className="whitespace-pre-wrap break-words">{lines.join("\n")}</span></Row> : null;
                })()}
                {!lead.phone && !lead.email && !lead.address && !lead.city && <p className="text-muted-foreground">No phone or email yet.</p>}
              </div>
            )}
          </section>

          <section className="rounded-xl border bg-card p-4 space-y-3">
            <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wide inline-flex items-center gap-1.5"><CalendarClock className="w-3.5 h-3.5" /> Follow-up</h2>
            <DateTimeField label="Follow-up" value={String(lead.nextFollowUpAt ?? "")} onChange={setFollowUp} />
            {!!lead.nextFollowUpAt && Date.parse(String(lead.nextFollowUpAt)) < Date.now() && <p className="text-xs text-red-600">Overdue — shows on your Today page.</p>}
            {!!lead.nextFollowUpAt && Date.parse(String(lead.nextFollowUpAt)) >= Date.now() && <p className="text-xs text-muted-foreground">You&apos;ll get a reminder at {formatDue(String(lead.nextFollowUpAt))}.</p>}
            {stage?.type === "lost" && (
              <div className="text-sm pt-1 border-t">
                <p className="text-xs text-muted-foreground mb-1">Lost because</p>
                <button onClick={() => setAskLost(true)} className="text-left hover:underline">{String(lead.lostReason || "") || <span className="text-muted-foreground">Not recorded — add a reason</span>}</button>
              </div>
            )}
          </section>

          <LeadCustomFields lead={lead} onSaved={(u) => setLead(u as FullLead)} />
          <LeadTracking lead={lead} />
        </div>

        {/* Right: work on the lead */}
        <section className="rounded-xl border bg-card min-w-0">
          <div role="tablist" className="flex border-b px-2">
            {tabs.map((t) => (
              <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
                className={`px-4 py-3 text-sm font-medium border-b-2 -mb-px transition-colors ${tab === t.key ? "border-indigo-600 text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
                {t.label}
                {!!t.count && <span className="ml-1.5 text-xs bg-muted text-muted-foreground px-1.5 py-0.5 rounded-full">{t.count}</span>}
              </button>
            ))}
          </div>
          <div key={tab} className="p-4 md:p-5 fade-in-fast">
            {tab === "activity" && <LeadActivity leadId={id} refreshKey={activityKey} />}
            {tab === "whatsapp" && convId && (
              <div className="flex flex-col h-[max(420px,min(620px,calc(100vh-240px)))] rounded-lg border overflow-hidden"><ChatPanel conversationId={convId} compact /></div>
            )}
            {tab === "email" && lead.email && <LeadEmail key={mailTo ?? lead.email} leadId={id} email={mailTo ?? lead.email} name={lead.name} onSent={() => setActivityKey((k) => k + 1)} />}
            {tab === "tasks" && <LeadTasks leadId={id} onChanged={refreshCounts} />}
            {tab === "files" && <LeadFiles leadId={id} onChanged={refreshCounts} />}
          </div>
        </section>
      </div>
    </div>
  );
}

function Row({ icon: Icon, children }: { icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 min-w-0">
      <Icon className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}


function LabelSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Type" className="h-9 shrink-0 rounded-lg border bg-background px-2 text-sm">
      <option value="">Type</option>
      {LABELS.map((l) => <option key={l} value={l}>{l}</option>)}
    </select>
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
