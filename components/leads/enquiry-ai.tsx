"use client";

import { useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import { aiBtn, aiPost, useAiOn } from "@/components/ui/ai-box";

export type Enquiry = { name: string; company: string; phone: string; email: string; city: string; state: string; zip: string; value: number; note: string };

/** New lead: paste an enquiry (IndiaMART, JustDial, email, WhatsApp) and AI fills in the form. */
export function EnquiryAi({ onRead }: { onRead: (e: Enquiry) => void }) {
  const on = useAiOn();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!on) return null;
  if (!open) return <button type="button" className={aiBtn} onClick={() => setOpen(true)}><Sparkles className="w-4 h-4" /> Fill from an enquiry</button>;
  async function go() {
    setBusy(true); setErr("");
    try { onRead(await aiPost<Enquiry>("/api/ai/enquiry", { text })); setOpen(false); setText(""); }
    catch (e) { setErr(e instanceof Error ? e.message : "Failed"); }
    finally { setBusy(false); }
  }
  return (
    <div className="basis-full rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 space-y-2 dark:border-indigo-900 dark:bg-indigo-950/30">
      <div className="flex items-center gap-2"><Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-300" /><p className="text-sm font-semibold flex-1">Fill from an enquiry</p>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="p-1 rounded-md hover:bg-accent"><X className="w-4 h-4" /></button></div>
      <textarea data-no-ai autoFocus rows={5} value={text} onChange={(e) => setText(e.target.value)} maxLength={8000} aria-label="Enquiry"
        placeholder="Paste an IndiaMART or JustDial enquiry, an email or a WhatsApp message. The AI fills in name, phone, company and what they want."
        className="w-full rounded-lg border bg-background p-2.5 text-sm" />
      <div className="flex items-center gap-2">
        <button type="button" className={aiBtn} onClick={go} disabled={busy || text.trim().length < 10}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}{busy ? "Reading…" : "Fill in"}</button>
        {err && <span className="text-xs text-red-600">{err}</span>}
      </div>
    </div>
  );
}
