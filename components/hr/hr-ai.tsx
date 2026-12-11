"use client";

import { useState } from "react";
import { Loader2, Printer, Sparkles } from "lucide-react";
import { SelectField } from "@/components/ui/select-field";
import { CopyButton, aiBtn, aiPost, useAiOn } from "@/components/ui/ai-box";

const KINDS = [
  ["offer", "Offer letter"], ["appointment", "Appointment letter"], ["increment", "Increment letter"], ["experience", "Experience certificate"],
  ["relieving", "Relieving letter"], ["salary", "Salary certificate"], ["warning", "Warning letter"],
] as const;

/** Staff page (managers): AI drafts an HR letter from their details; edit, copy or print it. */
export function HrLetterAi({ id }: { id: string }) {
  const on = useAiOn();
  const [kind, setKind] = useState<string>("appointment");
  const [busy, setBusy] = useState(false);
  const [letter, setLetter] = useState("");
  const [err, setErr] = useState("");
  if (!on) return null;
  async function go() {
    setBusy(true); setErr("");
    try { setLetter((await aiPost<{ letter: string }>(`/api/ai/hr-letter/${id}`, { kind })).letter); }
    catch (e) { setErr(e instanceof Error ? e.message : "Failed"); }
    finally { setBusy(false); }
  }
  function print() {
    const w = window.open("", "_blank", "width=800,height=900");
    if (!w) return;
    const pre = w.document.createElement("pre");
    pre.textContent = letter;
    pre.style.cssText = "white-space:pre-wrap;font:15px/1.6 Georgia,serif;margin:48px";
    w.document.body.appendChild(pre);
    w.document.title = KINDS.find((k) => k[0] === kind)?.[1] ?? "Letter";
    w.print();
  }
  return (
    <section className="phone-card p-4 space-y-3">
      <div className="flex items-center gap-2"><Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-300" /><h2 className="font-semibold text-sm flex-1">Letters</h2></div>
      <div className="flex flex-wrap items-center gap-2">
        <SelectField aria-label="Letter" value={kind} onChange={(e) => setKind(e.target.value)} className="h-9 rounded-lg border bg-background px-2 text-sm">
          {KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </SelectField>
        <button type="button" className={aiBtn} onClick={go} disabled={busy}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}{busy ? "Writing…" : letter ? "Write again" : "Write with AI"}</button>
      </div>
      {err && <p className="text-xs text-red-600">{err}</p>}
      {letter && (
        <>
          <textarea className="w-full rounded-lg border bg-background p-3 text-sm leading-relaxed font-serif" rows={16} value={letter} onChange={(e) => setLetter(e.target.value)} aria-label="Letter" />
          <div className="flex flex-wrap gap-2">
            <CopyButton text={letter} />
            <button type="button" onClick={print} className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium hover:bg-accent"><Printer className="w-3.5 h-3.5" />Print</button>
          </div>
          <p className="text-[11px] text-muted-foreground">Written by AI. Fill in anything in [brackets] and check it before signing.</p>
        </>
      )}
    </section>
  );
}
