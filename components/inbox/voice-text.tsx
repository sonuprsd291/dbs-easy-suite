"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { aiPost } from "@/components/ui/ai-box";

/** Under a voice note: its words, or a button to get them (when an AI model that can listen is set up). */
export function VoiceText({ id, saved, onLoad }: { id: string; saved?: string | null; onLoad?: () => void }) {
  const on = !!usePublicConfig().aiVoice;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const words = saved || text;
  if (words) return <p className="px-2 pt-1 max-w-64 whitespace-pre-wrap break-words" title="Written by AI from the voice note"><span className="text-[11px] text-neutral-500 dark:text-neutral-300/70">Voice to text: </span>{words}</p>;
  if (!on) return null;
  async function go() {
    setBusy(true); setErr("");
    try { setText((await aiPost<{ text: string }>(`/api/ai/voice/${id}`)).text); onLoad?.(); }
    catch (e) { setErr(e instanceof Error ? e.message : "Failed"); }
    finally { setBusy(false); }
  }
  return (
    <div className="px-2 pt-0.5 max-w-64">
      <button type="button" onClick={go} disabled={busy} className="inline-flex items-center gap-1 py-1 text-xs font-medium text-indigo-700 hover:underline disabled:opacity-60 dark:text-indigo-300">
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}{busy ? "Listening…" : "Show as text"}
      </button>
      {err && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{err}</p>}
    </div>
  );
}
