"use client";

/** DBS Easy WhatsApp: types and small pieces its screens share. */
import Link from "next/link";
import { CAMPAIGN_STATUS, pill, type Results } from "@/components/marketing/shared";
import { useCurrentUser } from "@/components/auth/use-current-user";

export type Status = "draft" | "scheduled" | "sending" | "paused" | "done" | "cancelled";
export type Stats = { total: number; queued: number; sent: number; delivered: number; read: number; failed: number; skipped: number; replied: number; optedOut: number; buttons: { text: string; people: number }[]; cost: Cost };
export type Cost = { rupees: number; charged: number; unknown: number };
export type Row = { id: string; name: string; status: Status; template: string; createdAt: string; scheduledAt: string | null; startedAt: string | null; finishedAt: string | null; note: string | null; by: string | null; to: string; stats: Stats; results: Results };

/** Meta counts up: a read message was also delivered and sent */
export const reach = (s: Stats) => ({ sent: s.sent + s.delivered + s.read, delivered: s.delivered + s.read, read: s.read });
/** Meta's charge, as an estimate: "₹12.40" and what it covers. Null until Meta has said it charged for something. */
export function costText(c: Cost): { value: string; sub: string } | null {
  if (!c.charged) return null;
  const known = c.charged - c.unknown;
  return { value: known ? `₹${c.rupees.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "–", sub: `${known.toLocaleString("en-IN")} charged, before GST${c.unknown ? `. ${c.unknown.toLocaleString("en-IN")} more at rates not set here` : ""}` };
}
export const people = (n: number) => `${n.toLocaleString("en-IN")} ${n === 1 ? "person" : "people"}`;
export const phone = (d: string) => (/^91\d{10}$/.test(d) ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : `+${d}`);

const LOOK: Record<Status, { label: string; cls: string }> = {
  draft: CAMPAIGN_STATUS.draft, scheduled: CAMPAIGN_STATUS.scheduled, sending: CAMPAIGN_STATUS.sending, paused: CAMPAIGN_STATUS.paused, done: CAMPAIGN_STATUS.sent,
  cancelled: { label: "Stopped", cls: CAMPAIGN_STATUS.paused.cls },
};
export function StatusPill({ status, label }: { status: Status; label?: string }) {
  return <span className={`${pill} shrink-0 ${LOOK[status].cls}`}>{label ?? LOOK[status].label}</span>;
}

export function NotConnected() {
  const { user } = useCurrentUser();
  return (
    <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
      WhatsApp isn&apos;t connected, so nothing can be sent yet. {user?.role === "admin" ? <Link href="/crm/settings#whatsapp" className="font-semibold underline">Connect it in Settings</Link> : "Ask an admin to connect it in Settings."}
    </p>
  );
}
