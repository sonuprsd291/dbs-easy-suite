"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, Search } from "lucide-react";

export type GstDetails = {
  gstin: string; legalName: string; tradeName: string; status: string; type: string; constitution: string; registeredOn: string;
  pan: string; address: string; building: string; street: string; locality: string; city: string; district: string; state: string; stateName: string; pincode: string;
};
/** Full one-line address from a GST lookup (address, city, state, PIN). */
export const gstAddressText = (d: GstDetails) => [d.address, d.city, d.stateName && `${d.stateName}${d.pincode ? ` - ${d.pincode}` : ""}`].filter(Boolean).join(", ");

const valid = (g: string) => /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g);

/**
 * A GSTIN box with a "Fetch" button: looks the business up through the GST API set in Core settings
 * and hands the registered details to `onFetched`, which fills the rest of the form.
 */
export function GstinField({ value, onChange, onFetched, className = "", inputClassName = "", placeholder = "15-character GSTIN", disabled, ariaLabel = "GSTIN" }: {
  value: string; onChange: (v: string) => void; onFetched: (d: GstDetails) => void; className?: string; inputClassName?: string; placeholder?: string; disabled?: boolean; ariaLabel?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const g = value.trim().toUpperCase();
  async function go() {
    setBusy(true); setNote(null);
    try {
      const r = await fetch(`/api/gst/lookup?gstin=${encodeURIComponent(g)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setNote({ ok: false, text: j.error ?? "Lookup failed" }); return; }
      const d = j as GstDetails;
      onFetched(d);
      const bad = /cancel|suspend|inactive/i.test(d.status);
      setNote({ ok: !bad, text: bad ? `This GSTIN is ${d.status.toLowerCase()}. Check before billing.` : `Filled from GST records${d.status ? ` · ${d.status}` : ""}${d.type ? ` · ${d.type}` : ""}` });
    } catch { setNote({ ok: false, text: "Network problem. Try again." }); }
    finally { setBusy(false); }
  }
  return (
    <span className={`block space-y-1 ${className}`}>
      <span className="flex gap-2">
        <input aria-label={ariaLabel} className={`${inputClassName} uppercase min-w-0 flex-1`} value={value} maxLength={15} placeholder={placeholder} disabled={disabled}
          onChange={(e) => { onChange(e.target.value.toUpperCase().replace(/\s/g, "")); setNote(null); }}
          onKeyDown={(e) => { if (e.key === "Enter" && valid(g)) { e.preventDefault(); go(); } }} />
        {!disabled && <button type="button" onClick={go} disabled={busy || !valid(g)} title={valid(g) ? "Fill in the registered name and address from the GST records" : "Enter the full 15-character GSTIN first"}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium hover:bg-muted disabled:opacity-40 whitespace-nowrap shrink-0">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}Fetch
        </button>}
      </span>
      {note && <span role={note.ok ? "status" : "alert"} className={`block text-[11px] leading-snug ${note.ok ? "text-green-700 dark:text-green-400" : "text-red-600"}`}>
        {note.ok && <CheckCircle2 className="w-3 h-3 inline -mt-0.5 mr-0.5" />}{note.text}</span>}
    </span>
  );
}
