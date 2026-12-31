"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, AlertCircle, X } from "lucide-react";
import type { InvoiceFull, InvoiceRow } from "@/lib/invoice-db";
import { Sidebar } from "@/components/layout/sidebar";
import { useCurrentUser } from "@/components/auth/use-current-user";

export type ListItem = InvoiceRow & { displayStatus: string; adjusted?: number };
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
  received: { label: "Received", cls: "bg-amber-500/10 text-amber-600 dark:text-amber-400" },
  adjusted: { label: "Adjusted", cls: "bg-green-500/10 text-green-600 dark:text-green-400" },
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

/**
 * What the signed-in person may do in Invoicing (admins = accountant). The server enforces the same rules.
 * "branch": a CRM Branch manager with the Sales role here: issues invoices for their branch's leads, but no reports.
 */
export function useInvoiceRole(): "accountant" | "sales" | "viewer" | "branch" | null {
  const { user, loading } = useCurrentUser();
  if (loading || !user) return null;
  const r = user.role === "admin" ? "accountant" : user.appRoles?.invoice ?? "sales";
  return r === "sales" && user.appRoles?.crm === "branch" ? "branch" : r;
}

type ConfirmOpts = { title: string; body?: string; action: string; danger?: boolean; /** The button that does nothing */ cancel?: string };

/** In-app replacement for window.confirm: `if (!(await confirm({...}))) return;` and render {dialog}. */
export function useConfirm() {
  const [opts, setOpts] = useState<ConfirmOpts | null>(null);
  const resolver = useRef<(v: boolean) => void>(() => {});
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((res) => { resolver.current = res; setOpts(o); }), []);
  const close = (v: boolean) => { resolver.current(v); setOpts(null); };
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!opts) return;
    okRef.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { resolver.current(false); setOpts(null); } };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [opts]);
  const dialog = opts ? (
    <Portal><div className="fixed inset-0 z-[60] grid place-items-center p-4" onClick={() => close(false)}>
      <div className="absolute inset-0 bg-black/40" />
      <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" onClick={(e) => e.stopPropagation()} className="relative w-full max-w-sm rounded-2xl border bg-background p-5 space-y-4 shadow-xl">
        <div className="space-y-1"><h2 id="confirm-title" className="text-base font-semibold">{opts.title}</h2>{opts.body && <p className="text-sm text-muted-foreground">{opts.body}</p>}</div>
        <div className="flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={() => close(false)}>{opts.cancel ?? "Keep it"}</button>
          <button ref={okRef} type="button" className={opts.danger ? `${btnPrimary} !bg-red-600 hover:!bg-red-700` : btnPrimary} onClick={() => close(true)}>{opts.action}</button>
        </div>
      </div>
    </div></Portal>
  ) : null;
  return { confirm, dialog };
}

/** Bottom-corner message. Success fades after a few seconds; errors stay until closed. */
export function Toast({ msg, onClose }: { msg: { ok: boolean; text: string; link?: string } | null; onClose: () => void }) {
  useEffect(() => {
    if (!msg?.ok) return;
    const t = setTimeout(onClose, 3500);
    return () => clearTimeout(t);
  }, [msg, onClose]);
  if (!msg) return null;
  return (
    <Portal><div className="fixed z-[55] left-4 right-4 sm:left-auto sm:right-6 sm:w-96 bottom-[calc(var(--mobile-nav-h,0px)+5rem)] lg:bottom-6">
      <div role={msg.ok ? "status" : "alert"} className={`flex items-start gap-2 rounded-xl border p-3 text-sm shadow-lg bg-background ${msg.ok ? "border-green-500/40" : "border-red-500/40"}`}>
        {msg.ok ? <CheckCircle2 className="w-4 h-4 mt-0.5 text-green-600 shrink-0" /> : <AlertCircle className="w-4 h-4 mt-0.5 text-red-600 shrink-0" />}
        <div className="mr-auto min-w-0 space-y-1"><p>{msg.text}</p>{msg.link && <a className="text-indigo-600 hover:underline" href={msg.link} target="_blank" rel="noreferrer">Open in WhatsApp instead</a>}</div>
        <button type="button" aria-label="Dismiss" className="p-0.5 rounded hover:bg-muted" onClick={onClose}><X className="w-4 h-4" /></button>
      </div>
    </div></Portal>
  );
}

/** Renders at the end of <body>, so fixed dialogs and bars aren't trapped by an animated page container. */
export function Portal({ children }: { children: React.ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => { setEl(document.body); }, []);
  return el ? createPortal(children, el) : null;
}
