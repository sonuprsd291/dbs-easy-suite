"use client";

import { useEffect, useState } from "react";
import { usePublicConfig } from "@/components/auth/use-public-config";

const ROWS = [
  { key: "ai.autoFollowups", def: true, label: "Write follow-up messages each morning", hint: "Overdue leads, quotes without an answer and overdue invoices, up to 30 a day. Staff check and send them from Today or Billing. Off: messages are written when someone asks." },
  { key: "ai.autoVoice", def: false, label: "Turn new WhatsApp voice notes into text", hint: "Every new voice note from customers goes to your AI provider. Off: staff tap “Show as text” on the ones they need." },
] as const;

/** Settings → AI: what the AI does without being asked. */
export function AiAutoCard() {
  const { ai, aiVoice } = usePublicConfig();
  const [v, setV] = useState<Record<string, boolean> | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { fetch("/api/settings", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject())).then((s) => setV(Object.fromEntries(ROWS.map((r) => [r.key, s[r.key] ? s[r.key] === "1" : r.def])))).catch(() => setErr("Couldn't load these settings")); }, []);
  if (!ai) return null;
  async function set(key: string, on: boolean) {
    const before = v; setErr(""); setV({ ...v, [key]: on });
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [key]: on ? "1" : "0" }) }).catch(() => null);
    if (!r?.ok) { setV(before); setErr("Couldn't save. Try again."); }
  }
  return (
    <section className="rounded-xl border bg-card p-4 space-y-3" aria-labelledby="ai-auto">
      <div><h2 id="ai-auto" className="font-semibold">What the AI does by itself</h2><p className="text-sm text-muted-foreground">It never sends anything to customers.</p></div>
      {v && ROWS.map((r) => {
        const off = r.key === "ai.autoVoice" && !aiVoice;
        return (
          <label key={r.key} className={`flex items-start gap-3 ${off ? "opacity-60" : "cursor-pointer"}`}>
            <input type="checkbox" className="mt-1 size-4 accent-indigo-600" checked={v[r.key] && !off} disabled={off} onChange={(e) => set(r.key, e.target.checked)} />
            <span><span className="block text-sm font-medium">{r.label}</span><span className="block text-xs text-muted-foreground">{off ? "Needs a Gemini, Groq or OpenAI model above." : r.hint}</span></span>
          </label>
        );
      })}
      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
    </section>
  );
}
