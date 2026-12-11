"use client";

import { useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import { aiPost, useAiOn } from "@/components/ui/ai-box";

/** Chat composer: ✨ Suggest reply → three AI replies to the customer's last message; tap one to put it in the box (edit, then send). */
export function AiReplies({ conversationId, onPick }: { conversationId: string; onPick: (text: string) => void }) {
  const on = useAiOn();
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState<string[] | null>(null);
  const [err, setErr] = useState("");
  if (!on) return null;
  async function go() {
    setBusy(true); setErr(""); setList(null);
    try { setList((await aiPost<{ replies: string[] }>(`/api/ai/chat-reply/${conversationId}`)).replies); }
    catch (e) { setErr(e instanceof Error ? e.message : "Failed"); }
    finally { setBusy(false); }
  }
  return (
    <>
      <button type="button" onClick={go} disabled={busy} title="Three replies to the customer's last message, written by AI"
        className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950 disabled:opacity-60">
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} {busy ? "Thinking…" : "Suggest reply"}
      </button>
      {err && <span className="text-xs text-red-600">{err}</span>}
      {list && (
        <div className="basis-full flex flex-col gap-1.5" role="list" aria-label="Suggested replies">
          {list.map((r, i) => (
            <button key={i} type="button" role="listitem" onClick={() => { onPick(r); setList(null); }}
              className="text-left text-sm rounded-xl border border-indigo-200 bg-indigo-50/50 px-3 py-2 hover:bg-indigo-50 dark:border-indigo-900 dark:bg-indigo-950/30 dark:hover:bg-indigo-950">{r}</button>
          ))}
          <button type="button" onClick={() => setList(null)} className="self-start inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><X className="w-3 h-3" /> Hide suggestions</button>
        </div>
      )}
    </>
  );
}
