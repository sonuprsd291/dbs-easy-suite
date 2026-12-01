"use client";

import { BASE_LABEL, DAY_SHORT, REPEAT_BASES, WEEK_ORDER, daysRepeat, repeatDays, type Repeat } from "@/lib/task-repeat";

/** DBS Easy Projects: shared types, labels and small pieces for the screens. */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/components/invoices/shared";
import { SelectField } from "@/components/ui/select-field";

export { api, btnGhost, btnPrimary, field, useConfirm, Toast, Portal, Shell, fmtDate } from "@/components/invoices/shared";

/** Project type (the API calls it billingType): fixed = one-time, retainer = ongoing, none = internal. */
export type BillingType = "fixed" | "retainer" | "none";
export type ProjectStatus = "planning" | "active" | "on_hold" | "completed" | "cancelled";
export type Priority = "low" | "normal" | "high" | "urgent";
export type Stage = { id: string; name: string; done: boolean };
export type Member = { id: string; name: string };

export type Project = {
  id: string; name: string; description: string | null; contactId: string | null; clientName: string | null; status: ProjectStatus;
  billingType: BillingType; startDate: string | null; dueDate: string | null; ownerId: string | null; members: string[];
  color: string; lastInvoicedOn: string | null; invoiceId: string | null; completedAt: string | null; createdBy: string | null; createdAt: string; updatedAt: string;
};
export type ProjectSummary = Project & { taskCount: number; doneCount: number; overdueCount: number; minutes: number; ownerName: string | null };
export type Task = {
  /** projectId null = a task on its own */
  id: string; projectId: string | null; projectName: string | null; title: string; description: string | null; stage: string; priority: Priority;
  assigneeId: string | null; assigneeName: string | null; dueDate: string | null; repeat: Repeat;
  checklist: { text: string; done: boolean }[]; position: number; completedAt: string | null; commentCount: number; minutes: number; createdBy: string | null;
  createdByName: string | null; createdAt: string; remindAt: string | null; clientHidden: boolean; service: string | null;
};
export type Activity = { id: string; projectId: string | null; taskId: string | null; userName: string | null; kind: string; text: string; taskTitle: string | null; projectName: string | null; createdAt: string };
export type { Repeat } from "@/lib/task-repeat";
export { repeatLabel, repeatPhrase } from "@/lib/task-repeat";

/** Repeat choice: the usual options, or "On certain days…" with a button per weekday. */
export function RepeatPicker({ value, onChange, className, compact }: { value: Repeat; onChange: (r: Repeat) => void; className: string; compact?: boolean }) {
  const days = repeatDays(value);
  return (
    <span className="block space-y-1.5">
      <SelectField aria-label="Repeat" className={className} value={days ? "custom" : value}
        onChange={(e) => onChange(e.target.value === "custom" ? daysRepeat([new Date().getDay() || 1]) : (e.target.value as Repeat))}>
        {REPEAT_BASES.map((k) => <option key={k} value={k}>{compact && k === "none" ? "Once" : BASE_LABEL[k]}</option>)}
        <option value="custom">On certain days of the week…</option>
      </SelectField>
      {days && (
        <span role="group" aria-label="Repeat on" className="flex flex-wrap gap-1">
          {WEEK_ORDER.map((d) => {
            const on = days.includes(d);
            return <button key={d} type="button" aria-pressed={on} title={on ? `Not on ${DAY_SHORT[d]}` : `Also on ${DAY_SHORT[d]}`}
              onClick={() => { const next = on ? days.filter((x) => x !== d) : [...days, d]; if (next.length) onChange(daysRepeat(next)); }}
              className={`w-10 rounded-md border py-1 text-xs font-medium ${on ? "bg-indigo-600 border-indigo-600 text-white" : "text-muted-foreground hover:bg-muted"}`}>{DAY_SHORT[d]}</button>;
          })}
        </span>
      )}
    </span>
  );
}
/** Where a task opens: its project's board, or the Tasks page for a task on its own. */
export const taskHref = (t: { id: string; projectId: string | null }) => (t.projectId ? `/projects/p/${t.projectId}?task=${t.id}` : `/projects/tasks?task=${t.id}`);
export type Service = { id: string; name: string };
export type Meta = { stages: Stage[]; services: Service[]; team: Member[]; templates: { id: string; name: string; billingType: BillingType; taskCount: number }[]; me: { id: string; manager: boolean; admin: boolean }; invoicing: boolean };

export const STATUS: Record<ProjectStatus, { label: string; cls: string }> = {
  planning: { label: "Planning", cls: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
  active: { label: "Active", cls: "bg-green-500/15 text-green-700 dark:text-green-300" },
  on_hold: { label: "On hold", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  completed: { label: "Completed", cls: "bg-muted text-muted-foreground" },
  cancelled: { label: "Cancelled", cls: "bg-muted text-muted-foreground line-through" },
};
export const BILLING: Record<BillingType, { label: string; hint: string }> = {
  fixed: { label: "One-time project", hint: "A job with an end, like a website. When it's completed you can create its invoice" },
  retainer: { label: "Ongoing (retainer)", hint: "Regular monthly work. Bill it with a recurring invoice in Invoicing" },
  none: { label: "Internal", hint: "Your own work, not for a client" },
};
export const PRIORITY: Record<Priority, { label: string; dot: string }> = {
  low: { label: "Low", dot: "bg-slate-400" },
  normal: { label: "Normal", dot: "bg-sky-500" },
  high: { label: "High", dot: "bg-amber-500" },
  urgent: { label: "Urgent", dot: "bg-red-500" },
};

export const billingLine = (p: Pick<Project, "billingType">) => (BILLING[p.billingType] ?? BILLING.fixed).label;
export const hours = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`);
/** Today's date on this device (local, not UTC). */
export const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export function ago(iso: string) {
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}
/** "Today 3:00 pm", "Tomorrow 9:00 am", "18 Nov, 10:30 am" for a reminder time. */
export function remindLabel(iso: string) {
  const d = new Date(iso), now = new Date();
  const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  const day = (x: Date) => x.toDateString();
  const tmr = new Date(now); tmr.setDate(now.getDate() + 1);
  if (day(d) === day(now)) return `Today ${time}`;
  if (day(d) === day(tmr)) return `Tomorrow ${time}`;
  return `${d.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, ${time}`;
}
/** Text with web links made clickable. */
export function Linkify({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<]+)/g);
  return <>{parts.map((p, i) => (/^https?:\/\//.test(p) ? <a key={i} href={p} target="_blank" rel="noreferrer" className="text-indigo-600 underline break-all">{p}</a> : <span key={i}>{p}</span>))}</>;
}
export const isOverdue = (t: Pick<Task, "dueDate">, done: boolean) => !done && !!t.dueDate && t.dueDate < todayISO();
export function dueLabel(d: string | null) {
  if (!d) return "";
  const t = todayISO();
  if (d === t) return "Today";
  const diff = Math.round((Date.parse(d + "T00:00:00Z") - Date.parse(t + "T00:00:00Z")) / 864e5);
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

/** The service a task is for, as a small tag (nothing when untagged or the service was removed). */
const SERVICE_TONES = ["bg-sky-500/15 text-sky-700 dark:text-sky-300", "bg-amber-500/15 text-amber-700 dark:text-amber-300", "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", "bg-rose-500/15 text-rose-700 dark:text-rose-300", "bg-teal-500/15 text-teal-700 dark:text-teal-300"];
export function serviceTone(services: Service[], id: string) { const i = services.findIndex((s) => s.id === id); return SERVICE_TONES[(i < 0 ? 0 : i) % SERVICE_TONES.length]; }
export function ServiceChip({ id, services }: { id: string | null | undefined; services: Service[] | undefined }) {
  const s = id ? services?.find((x) => x.id === id) : null;
  if (!s || !services) return null;
  return <span className={`inline-flex rounded-full px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${serviceTone(services, s.id)}`}>{s.name}</span>;
}

export function StatusPill({ status }: { status: ProjectStatus }) {
  const s = STATUS[status];
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${s.cls}`}>{s.label}</span>;
}
export function Initials({ name, size = 24 }: { name: string | null; size?: number }) {
  if (!name) return null;
  const i = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
  return <span title={name} aria-label={name} className="inline-grid place-items-center rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 font-semibold shrink-0" style={{ width: size, height: size, fontSize: size * 0.4 }}>{i}</span>;
}
export function Progress({ done, total, color = "#2563eb" }: { done: number; total: number; color?: string }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Tasks done">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
      </div>
      <span className="text-xs text-muted-foreground tabular-nums shrink-0 whitespace-nowrap text-right min-w-16">{done}/{total} done</span>
    </div>
  );
}

let metaCache: Promise<Meta | null> | null = null;
/** Columns, team and templates (cached for the page's life; call refresh after changing settings). */
export function useMeta() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback((fresh = false) => {
    if (fresh || !metaCache) metaCache = api<Meta>("/api/projects/meta").then((r) => (r.ok ? r.data : null));
    metaCache.then((m) => {
      setMeta(m); setFailed(!m);
      if (!m) metaCache = null; // try again next time instead of keeping the failure
    });
  }, []);
  useEffect(() => { load(); }, [load]);
  return { meta, failed, refresh: () => load(true) };
}
/** Shown when a Projects screen couldn't load. */
export function LoadError({ text = "Couldn't load this. Check your connection and try again.", onRetry }: { text?: string; onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/30 p-4 text-sm flex flex-wrap items-center gap-3">
      <span className="mr-auto">{text}</span>
      <button type="button" className="rounded-lg border bg-background px-3 py-1.5 text-sm hover:bg-muted" onClick={onRetry}>Try again</button>
    </div>
  );
}

/** Client search over Contacts (the same people the CRM and Invoicing use). */
export type Client = { id: string; name: string; company: string | null; phone: string | null; email: string | null };
export function ClientPicker({ value, onChange }: { value: { id: string | null; label: string }; onChange: (v: { id: string | null; label: string }) => void }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Client[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) { setRows([]); return; }
    const t = setTimeout(async () => { const r = await api<{ contacts: Client[] }>(`/api/contacts?q=${encodeURIComponent(q.trim())}&limit=6`); setRows(r.ok ? r.data.contacts : []); }, 200);
    return () => clearTimeout(t);
  }, [q]);
  if (value.id && !open) {
    return (
      <div className="flex items-center gap-2 rounded-lg border bg-background px-2.5 py-1.5 text-sm">
        <span className="mr-auto truncate">{value.label}</span>
        <button type="button" className="text-xs text-indigo-600 hover:underline" onClick={() => { setOpen(true); setQ(""); }}>Change</button>
        <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={() => onChange({ id: null, label: "" })}>Remove</button>
      </div>
    );
  }
  return (
    <div className="relative">
      <input aria-label="Search Contacts, or type a client name" className="rounded-lg border bg-background px-2.5 py-1.5 text-sm w-full" placeholder="Search Contacts, or type a client name" value={q || value.label}
        onChange={(e) => { setQ(e.target.value); onChange({ id: null, label: e.target.value }); }} onBlur={() => setTimeout(() => setOpen(false), 150)} onFocus={() => setOpen(true)} />
      {open && rows.length > 0 && (
        <ul className="absolute z-20 mt-1 w-full rounded-lg border bg-popover shadow-lg overflow-hidden">
          {rows.map((c) => (
            <li key={c.id}><button type="button" onMouseDown={(e) => e.preventDefault()} className="w-full text-left px-3 py-2 text-sm hover:bg-muted"
              onClick={() => { onChange({ id: c.id, label: c.company || c.name }); setQ(""); setOpen(false); }}>
              <span className="font-medium">{c.company || c.name}</span><span className="text-muted-foreground">{c.company && c.name !== c.company ? ` · ${c.name}` : ""}{c.phone ? ` · ${c.phone}` : ""}</span>
            </button></li>
          ))}
        </ul>
      )}
      {open && q.trim().length >= 2 && rows.length === 0 && <p className="text-xs text-muted-foreground mt-1">Not in Contacts: the name you typed is used as is.</p>}
    </div>
  );
}

/** A history list: "Ravi moved it to Review · 2h ago". `showTask`/`showProject` add context for feeds. */
export function ActivityList({ items, showTask, showProject, empty = "Nothing yet." }: { items: Activity[]; showTask?: boolean; showProject?: boolean; empty?: string }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-2.5">
      {items.map((a) => (
        <li key={a.id} className="flex gap-2.5 text-sm">
          <Initials name={a.userName ?? "?"} size={24} />
          <div className="min-w-0 flex-1">
            <p className="break-words"><span className="font-medium">{a.userName ?? "Someone"}</span> {a.text}
              {showTask && a.taskId && a.taskTitle && <> on <Link className="text-indigo-600 hover:underline" href={taskHref({ id: a.taskId, projectId: a.projectId })}>{a.taskTitle}</Link></>}</p>
            <p className="text-xs text-muted-foreground">{showProject && a.projectId ? <><Link className="hover:underline" href={`/projects/p/${a.projectId}`}>{a.projectName}</Link> · </> : null}{ago(a.createdAt)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
