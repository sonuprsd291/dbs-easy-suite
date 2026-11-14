"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Plus, Search, X } from "lucide-react";
import {
  api, BILLING, billingLine, btnGhost, btnPrimary, ClientPicker, field, fmtDate, hours, Initials, Progress, STATUS, StatusPill, useMeta,
  type BillingType, type Meta, type Project, type ProjectStatus, type ProjectSummary,
} from "./shared";

export function ProjectsList() {
  const router = useRouter();
  const sp = useSearchParams();
  const [status, setStatus] = useState(sp.get("status") ?? "open");
  const [billing, setBilling] = useState(sp.get("billing") ?? "all");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<ProjectSummary[] | null>(null);
  const [adding, setAdding] = useState(sp.get("new") === "1");
  const { meta } = useMeta();

  useEffect(() => { setAdding(sp.get("new") === "1"); setBilling(sp.get("billing") ?? "all"); }, [sp]);
  useEffect(() => {
    setRows(null);
    api<{ projects: ProjectSummary[] }>(`/api/projects?status=${status}`).then((r) => setRows(r.ok ? r.data.projects : []));
  }, [status]);

  const shown = useMemo(() => (rows ?? []).filter((p) => {
    const t = q.trim().toLowerCase();
    if (t && ![p.name, p.clientName, p.ownerName].some((v) => (v ?? "").toLowerCase().includes(t))) return false;
    return billing === "all" || p.billingType === billing;
  }), [rows, q, billing]);

  const sel = "px-2.5 py-2 rounded-lg border bg-background text-sm";
  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-6xl mx-auto w-full p-4 md:p-8 space-y-5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="mr-auto"><h1 className="text-2xl font-bold">All projects</h1><p className="text-sm text-muted-foreground">Every client job, retainer and internal project.</p></div>
          <button className={btnPrimary} onClick={() => setAdding((a) => !a)}>{adding ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />} {adding ? "Close" : "New project"}</button>
        </div>

        {adding && meta && <NewProject meta={meta} onCancel={() => setAdding(false)} onDone={(p) => router.push(`/projects/p/${p.id}`)} />}

        <div className="flex flex-wrap gap-2">
          <label className="relative flex-1 min-w-[200px]">
            <span className="sr-only">Search projects</span>
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input className={field + " !py-2 pl-9"} placeholder="Search project, client or lead" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <select aria-label="Status" className={sel} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="open">Open (not finished)</option>
            {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            <option value="all">Everything</option>
          </select>
          <select aria-label="Billing" className={sel} value={billing} onChange={(e) => setBilling(e.target.value)}>
            <option value="all">Any billing</option>
            {Object.entries(BILLING).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </div>

        {rows === null ? <div className="skeleton h-48 rounded-xl" /> : shown.length === 0 ? (
          <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground space-y-3">
            <p>{rows.length ? "No projects match these filters." : "No projects here yet."}</p>
            {!rows.length && !adding && <button className={btnPrimary} onClick={() => setAdding(true)}><Plus className="w-4 h-4" /> New project</button>}
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {shown.map((p) => (
              <Link key={p.id} href={`/projects/p/${p.id}`} className="rounded-xl border bg-card p-4 space-y-3 hover:border-indigo-400 border-t-4" style={{ borderTopColor: p.color }}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 mr-auto"><p className="font-semibold truncate">{p.name}</p><p className="text-xs text-muted-foreground truncate">{p.clientName || "No client"}</p></div>
                  <StatusPill status={p.status} />
                </div>
                <Progress done={p.doneCount} total={p.taskCount} color={p.color} />
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>{billingLine(p)}</span>
                  {p.dueDate && <span>Due {fmtDate(p.dueDate)}</span>}
                  {p.minutes > 0 && <span>{hours(p.minutes)} logged</span>}
                  {p.overdueCount > 0 && <span className="text-red-600">{p.overdueCount} overdue</span>}
                  <span className="ml-auto"><Initials name={p.ownerName} size={22} /></span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const COLORS = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#ec4899", "#8b5cf6", "#64748b"];
const rupees = (paise: number | null | undefined) => (paise ? String(paise / 100) : "");

/** Project form: used to create (with an optional template) and to edit on the project's Details tab. */
export function ProjectForm({ meta, initial, onSubmit, submitLabel, onCancel, showTemplate }: {
  meta: Meta; initial?: Partial<Project>; submitLabel: string; showTemplate?: boolean; onCancel?: () => void;
  onSubmit: (body: Record<string, unknown>) => Promise<string | null>;
}) {
  const [f, setF] = useState({
    name: initial?.name ?? "", description: initial?.description ?? "", status: (initial?.status ?? "active") as ProjectStatus,
    billingType: (initial?.billingType ?? "fixed") as BillingType, amount: rupees(initial?.amount ?? 0),
    startDate: initial?.startDate ?? "", dueDate: initial?.dueDate ?? "", ownerId: initial?.ownerId ?? meta.me.id, color: initial?.color ?? COLORS[0],
  });
  const [client, setClient] = useState<{ id: string | null; label: string }>({ id: initial?.contactId ?? null, label: initial?.clientName ?? "" });
  const [templateId, setTemplateId] = useState("");
  const money = meta.me.admin; // fees, prices and rates are for admins only
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  function pickTemplate(id: string) {
    setTemplateId(id);
    const t = meta.templates.find((x) => x.id === id);
    if (t) setF((v) => ({ ...v, billingType: t.billingType, amount: t.amount ? rupees(t.amount) : v.amount }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const amount = f.billingType === "none" ? 0 : Math.round(Number(f.amount || 0) * 100);
    if (money && (!Number.isFinite(amount) || amount < 0)) { setErr("Enter a valid amount"); return; }
    setBusy(true); setErr("");
    const e2 = await onSubmit({
      ...f, ...(money ? { amount } : { amount: undefined }), description: f.description || null, startDate: f.startDate || null, dueDate: f.dueDate || null, ownerId: f.ownerId || null,
      contactId: client.id, clientName: client.id ? undefined : client.label.trim() || null, ...(templateId ? { templateId } : {}),
    });
    setBusy(false);
    if (e2) setErr(e2);
  }

  const b = BILLING[f.billingType];
  const L = ({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) => (
    <label className={`space-y-1 ${wide ? "sm:col-span-2" : ""}`}><span className="block text-xs font-medium text-muted-foreground">{label}</span>{children}</label>
  );
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {/* L is a render helper, not a component with state, so inputs keep focus */}
        {L({ label: "Project name", wide: true, children: <input className={field} required autoFocus={!initial} placeholder="e.g. Sharma Dental website" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /> })}
        {L({ label: "Client", children: <ClientPicker value={client} onChange={setClient} /> })}
        {showTemplate && meta.templates.length > 0 && L({ label: "Start from a template", children: (
          <select className={field} value={templateId} onChange={(e) => pickTemplate(e.target.value)}>
            <option value="">Blank project</option>
            {meta.templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.taskCount} tasks)</option>)}
          </select>
        ) })}
        {L({ label: "Billing", children: (
          <select className={field} value={f.billingType} onChange={(e) => setF({ ...f, billingType: e.target.value as BillingType })}>
            {Object.entries(BILLING).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        ) })}
        {money && f.billingType !== "none" && L({ label: b.amountLabel, children: <input className={field} inputMode="decimal" type="number" min="0" step="0.01" placeholder="0" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /> })}
        {L({ label: "Starts", children: <input className={field} type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /> })}
        {L({ label: f.billingType === "retainer" ? "Ends (leave empty if ongoing)" : "Due", children: <input className={field} type="date" min={f.startDate || undefined} value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /> })}
        {L({ label: "Project lead", children: (
          <select className={field} value={f.ownerId} onChange={(e) => setF({ ...f, ownerId: e.target.value })}>
            <option value="">Nobody yet</option>
            {meta.team.map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === meta.me.id ? " (you)" : ""}</option>)}
          </select>
        ) })}
        {initial && L({ label: "Status", children: (
          <select className={field} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as ProjectStatus })}>
            {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        ) })}
        {L({ label: "Notes (scope, links, logins to ask for)", wide: true, children: <textarea className={field} rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /> })}
      </div>
      <fieldset className="flex flex-wrap items-center gap-2">
        <legend className="text-xs font-medium text-muted-foreground mb-1">Colour</legend>
        {COLORS.map((c) => (
          <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={f.color === c} onClick={() => setF({ ...f, color: c })}
            className={`w-7 h-7 rounded-full border-2 ${f.color === c ? "border-foreground" : "border-transparent"}`} style={{ background: c }} />
        ))}
      </fieldset>
      <p className="text-xs text-muted-foreground">{b.hint}.</p>
      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className={btnPrimary}>{busy ? "Saving…" : submitLabel}</button>
        {onCancel && <button type="button" className={btnGhost} onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

function NewProject({ meta, onDone, onCancel }: { meta: Meta; onDone: (p: Project) => void; onCancel: () => void }) {
  return (
    <section className="rounded-xl border bg-card p-4 md:p-6 space-y-3">
      <h2 className="font-semibold">New project</h2>
      <ProjectForm meta={meta} showTemplate submitLabel="Create project" onCancel={onCancel} onSubmit={async (body) => {
        const r = await api<Project>("/api/projects", { method: "POST", body: JSON.stringify(body) });
        if (!r.ok) return r.data.error ?? "Couldn't create the project";
        onDone(r.data);
        return null;
      }} />
    </section>
  );
}
