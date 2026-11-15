"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardPaste, ExternalLink, Loader2, Search } from "lucide-react";
import { GST_PORTAL_SEARCH, decodeGstin, type GstDetails, type GstinInfo } from "@/lib/gst-decode";

export type { GstDetails };
/** Full one-line address from a GST lookup (address, city, state, PIN). */
export const gstAddressText = (d: GstDetails) => [d.address, d.city, d.stateName && `${d.stateName}${d.pincode ? ` - ${d.pincode}` : ""}`].filter(Boolean).join(", ");

const valid = (g: string) => /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g);

/** Whether a paid GST API is set up (asked once per page load). */
let configured: Promise<boolean> | null = null;
const isConfigured = () => (configured ??= fetch("/api/gst/lookup?check=1", { cache: "no-store" }).then((r) => r.json()).then((j) => !!j.configured).catch(() => false));
/** Clear after the GST lookup settings change. */
export const resetGstConfigured = () => { configured = null; };

type Record_ = GstDetails & { source: string };

/**
 * A GSTIN box. With a GST API set up (Core settings → GST lookup) it has a "Fetch" button that fills
 * the registered name and address. Without one it works for free: it checks the number, shows the
 * state, PAN and kind of taxpayer, offers details already in your records, and reads details pasted
 * from the GST portal's search page.
 */
export function GstinField({ value, onChange, onFetched, className = "", inputClassName = "", placeholder = "15-character GSTIN", disabled, ariaLabel = "GSTIN", filled = false }: {
  value: string; onChange: (v: string) => void; onFetched: (d: GstDetails) => void; className?: string; inputClassName?: string; placeholder?: string; disabled?: boolean; ariaLabel?: string;
  /** The name and address are already filled in: keep quiet (no "found in records", no portal help unless asked). */
  filled?: boolean;
}) {
  const [api, setApi] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [record, setRecord] = useState<Record_ | null>(null);
  const [paste, setPaste] = useState<string | null>(null);
  const g = value.trim().toUpperCase();
  const info: GstinInfo | null = valid(g) ? decodeGstin(g) : null;
  const asked = useRef("");

  useEffect(() => { let on = true; isConfigured().then((c) => on && setApi(c)); return () => { on = false; }; }, []);

  // Free mode: look in your own records once the GSTIN is complete and correct.
  useEffect(() => {
    if (api !== false || disabled || !info?.ok || asked.current === g) return;
    asked.current = g;
    let on = true;
    fetch(`/api/gst/lookup?gstin=${encodeURIComponent(g)}&free=1`, { cache: "no-store" }).then((r) => r.json())
      .then((j) => { if (on && j.record) setRecord(j.record); }).catch(() => {});
    return () => { on = false; };
  }, [api, disabled, g, info?.ok]);

  function filled_(d: GstDetails, from: string) {
    onFetched(d);
    const bad = /cancel|suspend|inactive/i.test(d.status);
    setNote({ ok: !bad, text: bad ? `This GSTIN is ${d.status.toLowerCase()}. Check before billing.` : `Filled from ${from}${d.status ? ` · ${d.status}` : ""}${d.type ? ` · ${d.type}` : ""}` });
  }
  async function go() {
    setBusy(true); setNote(null);
    try {
      const r = await fetch(`/api/gst/lookup?gstin=${encodeURIComponent(g)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setNote({ ok: false, text: j.error ?? "Lookup failed" }); return; }
      filled_(j as GstDetails, "GST records");
    } catch { setNote({ ok: false, text: "Network problem. Try again." }); }
    finally { setBusy(false); }
  }
  async function readPaste() {
    if (!paste?.trim()) return;
    setBusy(true); setNote(null);
    try {
      const r = await fetch("/api/gst/lookup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ gstin: g, text: paste }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setNote({ ok: false, text: j.error ?? "Couldn't read that" }); return; }
      filled_(j as GstDetails, "the GST portal"); setPaste(null); setRecord(null);
    } catch { setNote({ ok: false, text: "Network problem. Try again." }); }
    finally { setBusy(false); }
  }

  const free = api === false && !disabled;
  return (
    <span className={`block space-y-1 ${className}`}>
      <span className="flex gap-2">
        <input aria-label={ariaLabel} className={`${inputClassName} uppercase placeholder:normal-case min-w-0 flex-1`} value={value} maxLength={15} placeholder={placeholder} disabled={disabled}
          onChange={(e) => { onChange(e.target.value.toUpperCase().replace(/\s/g, "")); setNote(null); setRecord(null); setPaste(null); }}
          onKeyDown={(e) => { if (e.key === "Enter" && api && valid(g)) { e.preventDefault(); go(); } }} />
        {api && !disabled && <button type="button" onClick={go} disabled={busy || !valid(g)} title={valid(g) ? "Fill in the registered name and address from the GST records" : "Enter the full 15-character GSTIN first"}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium hover:bg-muted disabled:opacity-40 whitespace-nowrap shrink-0">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}Fetch
        </button>}
      </span>
      {free && info && (info.ok
        ? <span className="flex flex-wrap items-center gap-x-1.5 text-[11px] leading-snug text-muted-foreground">
            <span><CheckCircle2 className="w-3 h-3 inline -mt-0.5 mr-0.5 text-green-600" />Valid GSTIN · {info.stateName}</span>
            {!filled && !record && paste === null && <><span aria-hidden>·</span><button type="button" className="text-indigo-600 hover:underline" onClick={() => setPaste("")}>Get details from GST portal</button></>}
          </span>
        : <span role="alert" className="block text-[11px] leading-snug text-red-600"><AlertTriangle className="w-3 h-3 inline -mt-0.5 mr-0.5" />{info.error}</span>)}
      {free && record && !filled && !note && <span className="flex flex-wrap items-center gap-x-2 text-[11px] leading-snug rounded-md bg-indigo-50 dark:bg-indigo-950/40 px-2 py-1">
        <span>Saved before: <b>{record.legalName || record.tradeName}</b></span>
        <button type="button" className="font-medium text-indigo-600 hover:underline" onClick={() => { const { source, ...d } = record; filled_(d, source); setRecord(null); }}>Use these details</button>
      </span>}
      {free && paste !== null && info?.ok && <span className="block space-y-1.5 rounded-md border p-2">
        <span className="block text-[11px] text-muted-foreground">
          1. <a href={GST_PORTAL_SEARCH} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline">Open the GST portal search<ExternalLink className="w-3 h-3 inline -mt-0.5 ml-0.5" /></a> and search this GSTIN.
          2. Copy the result (from &ldquo;Legal Name of Business&rdquo; to the address). 3. Paste it here.</span>
        <textarea aria-label="Details copied from the GST portal" rows={3} className="w-full rounded-md border bg-background px-2 py-1 text-xs" value={paste} onChange={(e) => setPaste(e.target.value)} />
        <span className="flex gap-2">
          <button type="button" disabled={busy || !paste.trim()} onClick={readPaste} className="inline-flex items-center gap-1 rounded-md bg-indigo-600 text-white px-2.5 py-1 text-xs font-medium hover:bg-indigo-700 disabled:opacity-50">
            {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <ClipboardPaste className="w-3 h-3" />}Fill details</button>
          <button type="button" onClick={() => setPaste(null)} className="rounded-md border px-2.5 py-1 text-xs hover:bg-muted">Cancel</button>
        </span>
      </span>}
      {note && <span role={note.ok ? "status" : "alert"} className={`block text-[11px] leading-snug ${note.ok ? "text-green-700 dark:text-green-400" : "text-red-600"}`}>
        {note.ok && <CheckCircle2 className="w-3 h-3 inline -mt-0.5 mr-0.5" />}{note.text}</span>}
    </span>
  );
}
