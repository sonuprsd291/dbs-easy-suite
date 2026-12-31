"use client";

/** DBS Easy Email: shared types, data hooks and small pieces every Email screen uses. */
import { useCallback, useEffect, useState } from "react";
export { api, Shell } from "@/components/invoices/shared";
export { Empty, Field, ghost, input, Notice, Page, primary, Seg, Title, Toggle, Initials } from "@/components/hr/shared";
import { api } from "@/components/invoices/shared";

export type Mailbox = {
  id: string; name: string; address: string; fromName: string | null; imapHost: string | null; imapPort: number; imapSecure: boolean;
  smtpHost: string; smtpPort: number; smtpSecure: boolean; username: string; hasPassword: boolean; signature: string | null; members: string[] | null;
  dailyLimit: number; perMinute: number; sync: boolean; lastSyncAt: string | null; syncError: string | null;
};
export type Meta = {
  role: "manager" | "member"; me: { id: string; name: string }; mailboxes: Mailbox[]; users: { id: string; name: string; role: string }[];
  counts: { open: number; mine: number; unassigned: number; unread: number };
  settings: { footer: string; address: string; trackOpens: boolean; trackClicks: boolean } | null;
  crm: boolean; billing: boolean; stages: { id: string; name: string }[]; labels: string[];
  /** The email set up in Settings → Email, when it isn't a mailbox here yet (managers) */
  core: { address: string; name: string; kind: "smtp" | "microsoft" | "zoho" } | null;
};
export type Thread = {
  id: string; mailboxId: string; mailboxName?: string; subject: string; peer: string; peerName: string | null; contactId: string | null; leadId: string | null;
  assignedTo: string | null; status: "open" | "closed"; unread: number; snippet: string | null; lastMessageAt: string; lastInboundAt: string | null;
};
export type Attachment = { name: string; mime: string; size: number; file: string };
export type Message = {
  id: string; direction: "inbound" | "outbound"; fromAddr: string; fromName: string | null; toAddr: string | null; cc: string | null; subject: string | null;
  text: string | null; html: string | null; attachments: Attachment[]; sentBy: string | null; status: string; error: string | null; kind: "mail" | "note"; createdAt: string; openedAt?: string | null; opens?: number;
};
export type Stats = { total: number; queued: number; held: number; sent: number; failed: number; skipped: number; opened: number; clicked: number; unsubscribed: number; replied: number; bounced: number };
/** What followed: null = an app that is off, or that this person may not open */
export type Results = { leads: number | null; won: number | null; wonValue: number | null; sales: number | null; revenue: number | null };
export const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export function useEmailMeta() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const load = useCallback(() => { void api<Meta>("/api/email/meta").then((r) => r.ok && setMeta(r.data)); }, []);
  useEffect(load, [load]);
  return { meta, reload: load };
}

const IST = { timeZone: "Asia/Kolkata" } as const;
/** "10:42 am" today, "Tue" this week, "8 Dec" this year, else "8 Dec 2025" */
export function when(iso: string) {
  const d = new Date(iso), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("en-IN", { ...IST, hour: "numeric", minute: "2-digit" }).toLowerCase();
  if (now.getTime() - d.getTime() < 6 * 86_400_000) return d.toLocaleDateString("en-IN", { ...IST, weekday: "short" });
  return d.toLocaleDateString("en-IN", { ...IST, day: "numeric", month: "short", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}
export const fullTime = (iso: string) => new Date(iso).toLocaleString("en-IN", { ...IST, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
export const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "–");
export const size = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export const pill = "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold";
export const CAMPAIGN_STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: "Draft", cls: "bg-muted text-muted-foreground" },
  scheduled: { label: "Scheduled", cls: "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300" },
  sending: { label: "Sending", cls: "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300" },
  paused: { label: "Paused", cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" },
  sent: { label: "Sent", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" },
};

/** A small number with a label, for campaign and sequence results */
export function Metric({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="phone-card px-4 py-3">
      <p className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-2xl font-extrabold tabular-nums">{value}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

/** Leads, won deals and money that followed a campaign or sequence */
export function ResultCards({ results: r }: { results: Results }) {
  if (r.leads == null && r.revenue == null) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold">What it led to</h2>
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
        {r.leads != null && <Metric label="New leads" value={r.leads.toLocaleString("en-IN")} />}
        {r.won != null && <Metric label="Deals won" value={r.won.toLocaleString("en-IN")} sub={r.wonValue ? `worth ${rupees(r.wonValue)}` : undefined} />}
        {r.revenue != null && <Metric label="Payments" value={rupees(r.revenue)} sub={`${r.sales ?? 0} invoice${r.sales === 1 ? "" : "s"} paid, incl. GST`} />}
      </div>
      <p className="text-xs text-muted-foreground">Counted when it happens within 30 days of a click or reply, or 7 days of an open. If someone acted on several emails, the last one gets the credit. Deals and payments can be the same sale, so don&apos;t add them together.</p>
    </section>
  );
}

export const MERGE_FIELDS = [
  { tag: "{{first_name|there}}", label: "First name" }, { tag: "{{name}}", label: "Full name" },
  { tag: "{{company}}", label: "Company" }, { tag: "{{email}}", label: "Email" },
];
export const INVOICE_FIELDS = [
  { tag: "{{invoice_number}}", label: "Invoice number" }, { tag: "{{amount_due}}", label: "Amount due" },
  { tag: "{{due_date}}", label: "Due date" }, { tag: "{{invoice_link}}", label: "Invoice link" },
];
