"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Pencil, Send, Trash2, X } from "lucide-react";
const btn = "inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border bg-card text-sm font-medium hover:bg-muted disabled:opacity-60";
const btnPrimary = "inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-60";
async function api<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const r = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
    const d = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, data: d as T } : { ok: false, error: (d as { error?: string }).error ?? "Something went wrong" };
  } catch { return { ok: false, error: "Couldn't reach the server" }; }
}

export type PreviewInvoice = { id: string; number: string; status: string; token?: string; type?: string };

/**
 * An invoice or quote as the customer will get it, in a popup over the page you're on (a lead, a repair job…):
 * check it, then send it, edit it in Billing, or throw the draft away.
 */
export function InvoicePreview({ invoice, onClose, onChanged }: { invoice: PreviewInvoice; onClose: () => void; onChanged: () => void }) {
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [v, setV] = useState(0);
  // A document without the business name / address looks unfinished: say where to fill them in
  const [noSeller, setNoSeller] = useState(false);
  // Status as it is now (sending a draft issues it)
  const [status, setStatus] = useState(invoice.status);
  useEffect(() => {
    let on = true;
    api<{ status?: string; seller?: { name?: string; address?: string } }>(`/api/invoices/${invoice.id}`).then((r) => { if (on && r.ok) { setNoSeller(!r.data.seller?.name?.trim() || !r.data.seller?.address?.trim()); if (r.data.status) setStatus(r.data.status); } });
    return () => { on = false; };
  }, [invoice.id, v]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);

  async function send() {
    setBusy("send"); setMsg(null);
    const r = await api<{ waLink?: string }>(`/api/invoices/${invoice.id}/send`, { method: "POST", body: JSON.stringify({ channel: "whatsapp" }) });
    setBusy("");
    setMsg(r.ok ? { ok: true, text: "Sent on WhatsApp" } : { ok: false, text: r.error });
    if (r.ok) { setV((x) => x + 1); onChanged(); }
  }
  async function remove() {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setBusy("delete");
    const r = await api(`/api/invoices/${invoice.id}`, { method: "DELETE" });
    setBusy("");
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    onChanged(); onClose();
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 grid place-items-center p-2 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="inv-prev-title" onClick={(e) => e.stopPropagation()} className="pop-in w-full max-w-3xl h-[92dvh] rounded-2xl bg-card shadow-xl flex flex-col overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <h2 id="inv-prev-title" className="font-semibold mr-auto">{invoice.type === "quote" ? "Quote" : "Invoice"} {invoice.number} {status === "draft" && <span className="ml-1 text-xs font-medium px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300">Draft</span>}</h2>
          <button className={btnPrimary} onClick={() => void send()} disabled={!!busy}>{busy === "send" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send on WhatsApp</button>
          <Link href={`/invoicing/invoices/${invoice.id}`} className={btn}><Pencil className="w-4 h-4" /> Edit</Link>
          {status === "draft" && (
            <button className={`${btn} ${confirmDelete ? "border-red-300 text-red-600" : "text-muted-foreground"}`} onClick={() => void remove()} onBlur={() => setConfirmDelete(false)} disabled={!!busy} aria-label="Delete draft">
              <Trash2 className="w-4 h-4" />{confirmDelete && " Delete draft?"}
            </button>
          )}
          <button className="p-1.5 rounded hover:bg-muted" onClick={onClose} aria-label="Close"><X className="w-4 h-4" /></button>
        </div>
        {msg && <p role="status" className={`px-4 py-2 text-sm border-b ${msg.ok ? "text-emerald-700 bg-emerald-50 dark:bg-emerald-950/30" : "text-red-700 bg-red-50 dark:bg-red-950/30"}`}>{msg.text}</p>}
        {noSeller && (
          <div role="alert" className="px-4 py-2.5 text-sm border-b bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="mr-auto">Your business name or address is missing. Add it to the branch in <a href="/crm/settings#pack:branches" target="_blank" className="font-medium underline">Settings → Branches → Receipts and invoices</a>{" "}or in <a href="/invoicing/settings" target="_blank" className="font-medium underline">Invoicing settings</a>.</span>
            <button className="font-medium underline" onClick={() => setV((x) => x + 1)}>Check again</button>
          </div>
        )}
        {/* The page the customer opens from WhatsApp (works everywhere, unlike a PDF inside a frame) */}
        <iframe key={v} title={`Invoice ${invoice.number}`} src={invoice.token ? `/i/${invoice.token}` : `/api/invoices/${invoice.id}/pdf`} className="flex-1 w-full bg-muted" />
        <div className="border-t px-4 py-2 text-xs text-muted-foreground flex items-center gap-3">
          <span className="mr-auto">This is what the customer sees.</span>
          <a href={`/api/invoices/${invoice.id}/pdf?download=1`} download className="text-indigo-600 hover:underline">Download PDF</a>
        </div>
      </div>
    </div>
  );
}
