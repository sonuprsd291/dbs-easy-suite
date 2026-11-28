"use client";

import { w } from "@/lib/words";
import { useState } from "react";
import { X } from "lucide-react";

export const LOST_REASONS = ["Price too high", "Not interested", "No response", "Bought elsewhere", "Wrong number / fake", "Not a good fit", "Timing not right"];

/** Small card that asks why a lead was lost. Saves with one tap; "Skip" closes it. */
export function LostReasonPrompt({ leadId, leadName, onDone }: { leadId: string; leadName: string; onDone: () => void }) {
  const [other, setOther] = useState("");
  async function save(reason: string) {
    if (!reason.trim()) return;
    await fetch(`/api/leads/${leadId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lostReason: reason }) }).catch(() => {});
    onDone();
  }
  return (
    <div role="dialog" aria-label={w("Why was this lead lost?")} className="fixed z-50 bottom-4 right-4 left-4 sm:left-auto sm:w-96 rounded-xl border bg-card shadow-lg p-4 space-y-3">
      <div className="flex items-start gap-2">
        <p className="text-sm font-medium flex-1 min-w-0">Why was <span className="break-words">{leadName}</span> lost?</p>
        <button onClick={onDone} aria-label="Skip" className="p-1 -m-1 text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {LOST_REASONS.map((r) => (
          <button key={r} onClick={() => save(r)} className="px-2.5 py-1 rounded-full border text-xs hover:bg-muted">{r}</button>
        ))}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); save(other); }}>
        <input value={other} onChange={(e) => setOther(e.target.value)} maxLength={200} placeholder="Other reason…" className="flex-1 min-w-0 rounded-md border bg-background px-2.5 py-1.5 text-xs" />
        <button disabled={!other.trim()} className="px-3 py-1.5 rounded-md bg-indigo-600 text-white text-xs disabled:opacity-50">Save</button>
      </form>
    </div>
  );
}
