"use client";

import { useState } from "react";
import { Check, Copy, Loader2, RefreshCw, Sparkles, X } from "lucide-react";
import { usePublicConfig } from "@/components/auth/use-public-config";

/** Is an AI model set up (Settings → AI)? AI buttons show only then. */
export const useAiOn = () => !!usePublicConfig().ai;

/** POST to an AI route and get its JSON, or throw with its message. */
export async function aiPost<T>(url: string, body?: unknown, form?: FormData): Promise<T> {
  const r = await fetch(url, form ? { method: "POST", body: form } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) }).catch(() => null);
  if (!r) throw new Error("No connection. Try again.");
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "The AI couldn't answer just now");
  return j as T;
}

export function CopyButton({ text, label = "Copy", className = "" }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }}
      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium hover:bg-accent ${className}`}>
      {done ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}{done ? "Copied" : label}
    </button>
  );
}

export const aiBtn = "inline-flex h-9 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-60 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-300";

/**
 * A ✨ button that asks the AI for something, then shows the answer in a box (with Again and close).
 * Renders nothing when no AI model is set up.
 */
export function AiBox<T>({ label, run, children, hint, className = "" }: {
  label: string; run: () => Promise<T>; children: (r: T) => React.ReactNode; hint?: string; className?: string;
}) {
  const on = useAiOn();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<T | null>(null);
  const [err, setErr] = useState("");
  if (!on) return null;
  async function go() {
    setBusy(true); setErr("");
    try { setRes(await run()); } catch (e) { setErr(e instanceof Error ? e.message : "Failed"); }
    finally { setBusy(false); }
  }
  if (!res) return (
    <div className={className}>
      <button type="button" onClick={go} disabled={busy} className={aiBtn} title={hint}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}{busy ? "Thinking…" : label}
      </button>
      {err && <p className="mt-1.5 text-xs text-red-600">{err}</p>}
    </div>
  );
  return (
    <div className={`rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 dark:border-indigo-900 dark:bg-indigo-950/30 ${className}`}>
      <div className="flex items-center gap-2 mb-2">
        <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-300" />
        <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 flex-1">{label}</span>
        <button type="button" onClick={go} disabled={busy} aria-label="Ask again" title="Ask again" className="p-1 rounded-md text-muted-foreground hover:bg-accent">
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
        </button>
        <button type="button" onClick={() => setRes(null)} aria-label="Close" className="p-1 rounded-md text-muted-foreground hover:bg-accent"><X className="w-3.5 h-3.5" /></button>
      </div>
      {children(res)}
      {err && <p className="mt-1.5 text-xs text-red-600">{err}</p>}
      <p className="mt-2 text-[11px] text-muted-foreground">Written by AI. Check before you use it.</p>
    </div>
  );
}

/** ✨ Fill from a photo/PDF: pick or take a picture, the AI reads it, `onRead` gets the details. Hidden without an AI model. */
export function AiScanButton<T>({ label, url, onRead, accept = "image/*,application/pdf", className = "" }: {
  label: string; url: string; onRead: (r: T) => void; accept?: string; className?: string;
}) {
  const on = useAiOn();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  if (!on) return null;
  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true); setMsg("");
    const fd = new FormData(); fd.append("file", file);
    try { onRead(await aiPost<T>(url, undefined, fd)); setMsg("Filled in by AI. Check the details before saving."); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Failed"); }
    finally { setBusy(false); }
  }
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      <label className={`${aiBtn} cursor-pointer ${busy ? "pointer-events-none opacity-60" : ""}`}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}{busy ? "Reading…" : label}
        <input type="file" accept={accept} className="sr-only" disabled={busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </div>
  );
}

export type HsnSuggestion = { hsn: string; gstRate: number | null; unit: string; category: string; note: string; source?: "own" | "ai" };

/** ✨ next to HSN: suggests the HSN/SAC code, GST rate and unit from the item name. Hidden without an AI model. */
export function AiHsnButton({ name, onPick, className = "" }: { name: string; onPick: (s: HsnSuggestion) => void; className?: string }) {
  const on = useAiOn();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  if (!on) return null;
  async function go() {
    setBusy(true); setNote("");
    try { const s = await aiPost<HsnSuggestion>("/api/ai/hsn", { name }); onPick(s); setNote(`${s.source === "own" ? "From your items" : "AI suggestion"}: HSN ${s.hsn}${s.gstRate != null ? `, GST ${s.gstRate}%` : ""}. ${s.note} Check with your accountant.`); }
    catch (e) { setNote(e instanceof Error ? e.message : "Failed"); }
    finally { setBusy(false); }
  }
  return (
    <div className={className}>
      <button type="button" onClick={go} disabled={busy || name.trim().length < 2} title={name.trim().length < 2 ? "Type the item name first" : "Suggest HSN, GST and unit with AI"}
        className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline disabled:opacity-50 disabled:no-underline dark:text-indigo-300">
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}{busy ? "Finding…" : "Suggest HSN & GST"}
      </button>
      {note && <p className="mt-1 text-[11px] text-muted-foreground">{note}</p>}
    </div>
  );
}

/**
 * ✨ Draft with AI: asks `url` for { text } and puts it in the box. Whatever is typed already goes along as a hint
 * ("say yes, delivery Monday"), so a few words become a full reply. Hidden without an AI model.
 */
export function AiDraftButton({ url, hint, onText, label = "Draft reply" }: { url: string; hint?: string; onText: (t: string) => void; label?: string }) {
  const on = useAiOn();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!on) return null;
  async function go() {
    setBusy(true); setErr("");
    try { onText((await aiPost<{ text: string }>(url, { hint: hint?.trim() || "" })).text); }
    catch (e) { setErr(e instanceof Error ? e.message : "Failed"); }
    finally { setBusy(false); }
  }
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={go} disabled={busy} title={hint?.trim() ? "AI writes the full reply from your notes" : "AI writes a reply to the last message"}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-indigo-700 hover:bg-indigo-50 disabled:opacity-60 dark:text-indigo-300 dark:hover:bg-indigo-950">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}{busy ? "Writing…" : label}
      </button>
      {err && <span className="text-xs text-red-600">{err}</span>}
    </span>
  );
}
