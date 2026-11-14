"use client";

/** DBS Easy Projects: shared types, labels and small pieces for the screens. */
import { useCallback, useEffect, useState } from "react";
import { formatINR } from "@/lib/gst";
import { api } from "@/components/invoices/shared";

export { api, btnGhost, btnPrimary, field, useConfirm, Toast, Portal, Shell, fmtDate } from "@/components/invoices/shared";

export type BillingType = "retainer" | "fixed" | "hourly" | "none";
export type ProjectStatus = "planning" | "active" | "on_hold" | "completed" | "cancelled";
export type Priority = "low" | "normal" | "high" | "urgent";
export type Stage = { id: string; name: string; done: boolean };
export type Member = { id: string; name: string };

export type Project = {
  id: string; name: string; description: string | null; contactId: string | null; clientName: string | null; status: ProjectStatus;
  billingType: BillingType; amount: number | null; startDate: string | null; dueDate: string | null; ownerId: string | null; members: string[];
  color: string; lastInvoicedOn: string | null; createdBy: string | null; createdAt: string; updatedAt: string;
};
export type ProjectSummary = Project & { taskCount: number; doneCount: number; overdueCount: number; minutes: number; unbilledMinutes: number; ownerName: string | null };
export type Task = {
  id: string; projectId: string; projectName: string; title: string; description: string | null; stage: string; priority: Priority;
  assigneeId: string | null; assigneeName: string | null; dueDate: string | null; repeat: "none" | "weekly" | "monthly";
  checklist: { text: string; done: boolean }[]; position: number; completedAt: string | null; commentCount: number; minutes: number; createdBy: string | null;
};
export type Meta = { stages: Stage[]; team: Member[]; templates: { id: string; name: string; billingType: BillingType; amount: number | null; taskCount: number }[]; me: { id: string; manager: boolean; admin: boolean }; invoicing: boolean };

export const STATUS: Record<ProjectStatus, { label: string; cls: string }> = {
  planning: { label: "Planning", cls: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
  active: { label: "Active", cls: "bg-green-500/15 text-green-700 dark:text-green-300" },
  on_hold: { label: "On hold", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  completed: { label: "Completed", cls: "bg-muted text-muted-foreground" },
  cancelled: { label: "Cancelled", cls: "bg-muted text-muted-foreground line-through" },
};
export const BILLING: Record<BillingType, { label: string; amountLabel: string; hint: string }> = {
  retainer: { label: "Monthly retainer", amountLabel: "Monthly fee (₹)", hint: "A fixed fee every month" },
  fixed: { label: "Fixed price", amountLabel: "Project price (₹)", hint: "One price for the whole job, billed in full or in parts" },
  hourly: { label: "Hourly", amountLabel: "Hourly rate (₹)", hint: "Bill the time your team logs" },
  none: { label: "Not billed", amountLabel: "", hint: "Internal work, or billed some other way" },
};
export const PRIORITY: Record<Priority, { label: string; dot: string }> = {
  low: { label: "Low", dot: "bg-slate-400" },
  normal: { label: "Normal", dot: "bg-sky-500" },
  high: { label: "High", dot: "bg-amber-500" },
  urgent: { label: "Urgent", dot: "bg-red-500" },
};

/** Amount is null for non-admins (the server hides it), so they see only the billing type. */
export const billingLine = (p: Pick<Project, "billingType" | "amount">) =>
  p.billingType === "none" ? "Not billed" : `${BILLING[p.billingType].label}${p.amount ? ` · ${formatINR(p.amount, { decimals: false })}${p.billingType === "retainer" ? "/month" : p.billingType === "hourly" ? "/hr" : ""}` : ""}`;
export const hours = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`);
export const todayISO = () => new Date().toISOString().slice(0, 10);
export const isOverdue = (t: Pick<Task, "dueDate">, done: boolean) => !done && !!t.dueDate && t.dueDate < todayISO();
export function dueLabel(d: string | null) {
  if (!d) return "";
  const t = todayISO();
  if (d === t) return "Today";
  const diff = Math.round((Date.parse(d) - Date.parse(t)) / 864e5);
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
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
export function Progress({ done, total, color = "#6366f1" }: { done: number; total: number; color?: string }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Tasks done">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
      </div>
      <span className="text-xs text-muted-foreground tabular-nums w-16 text-right">{done}/{total} done</span>
    </div>
  );
}

let metaCache: Promise<Meta | null> | null = null;
/** Columns, team and templates (cached for the page's life; call refresh after changing settings). */
export function useMeta() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const load = useCallback((fresh = false) => {
    if (fresh || !metaCache) metaCache = api<Meta>("/api/projects/meta").then((r) => (r.ok ? r.data : null));
    metaCache.then(setMeta);
  }, []);
  useEffect(() => { load(); }, [load]);
  return { meta, refresh: () => load(true) };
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
      <input className="rounded-lg border bg-background px-2.5 py-1.5 text-sm w-full" placeholder="Search Contacts, or type a client name" value={q || value.label}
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
