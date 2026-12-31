"use client";

/** DBS Easy Email: shared types, data hooks and small pieces every Email screen uses. */
import { useCallback, useEffect, useState } from "react";
export { api, Shell } from "@/components/invoices/shared";
export { Empty, Field, ghost, input, Notice, Page, primary, Seg, Title, Toggle, Initials } from "@/components/hr/shared";
import { api } from "@/components/invoices/shared";
export { CAMPAIGN_STATUS, fullTime, Metric, pct, pill, ResultCards, rupees, type Results } from "@/components/marketing/shared";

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
export const size = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export const MERGE_FIELDS = [
  { tag: "{{first_name|there}}", label: "First name" }, { tag: "{{name}}", label: "Full name" },
  { tag: "{{company}}", label: "Company" }, { tag: "{{email}}", label: "Email" },
];
export const INVOICE_FIELDS = [
  { tag: "{{invoice_number}}", label: "Invoice number" }, { tag: "{{amount_due}}", label: "Amount due" },
  { tag: "{{due_date}}", label: "Due date" }, { tag: "{{invoice_link}}", label: "Invoice link" },
];
