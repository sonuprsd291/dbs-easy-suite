"use client";

import type { InvoiceFull, InvoiceRow } from "@/lib/invoice-db";
import { Sidebar } from "@/components/layout/sidebar";
import { useCurrentUser } from "@/components/auth/use-current-user";

export type ListItem = InvoiceRow & { displayStatus: string };
export type Doc = InvoiceFull;

export const field = "rounded-lg border bg-background px-2.5 py-1.5 text-sm w-full";
export const btnPrimary = "inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 text-white px-3 py-2 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50";
export const btnGhost = "inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50";

const STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: "Draft", cls: "bg-muted text-muted-foreground" },
  sent: { label: "Sent", cls: "bg-blue-500/10 text-blue-600 dark:text-blue-400" },
  partial: { label: "Part paid", cls: "bg-amber-500/10 text-amber-600 dark:text-amber-400" },
  paid: { label: "Paid", cls: "bg-green-500/10 text-green-600 dark:text-green-400" },
  overdue: { label: "Overdue", cls: "bg-red-500/10 text-red-600 dark:text-red-400" },
  cancelled: { label: "Cancelled", cls: "bg-muted text-muted-foreground line-through" },
  accepted: { label: "Accepted", cls: "bg-green-500/10 text-green-600 dark:text-green-400" },
  rejected: { label: "Declined", cls: "bg-red-500/10 text-red-600 dark:text-red-400" },
  expired: { label: "Expired", cls: "bg-muted text-muted-foreground" },
};

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, cls: "bg-muted" };
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${s.cls}`}>{s.label}</span>;
}

export const fmtDate = (s: string | null | undefined) =>
  s ? new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "";

export async function api<T = unknown>(url: string, init?: RequestInit): Promise<{ ok: boolean; data: T & { error?: string } }> {
  try {
    const r = await fetch(url, { cache: "no-store", ...init, headers: init?.body ? { "Content-Type": "application/json", ...(init.headers ?? {}) } : init?.headers });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, data };
  } catch {
    return { ok: false, data: { error: "Network problem. Try again." } as T & { error?: string } };
  }
}

export function Shell({ children }: { children: React.ReactNode }) {
  return <div className="app-shell bg-background"><Sidebar />{children}</div>;
}

/** What the signed-in person may do in Invoicing (admins = accountant). The server enforces the same rules. */
export function useInvoiceRole(): "accountant" | "sales" | "viewer" | null {
  const { user, loading } = useCurrentUser();
  if (loading || !user) return null;
  return user.role === "admin" ? "accountant" : user.appRoles?.invoice ?? "sales";
}
