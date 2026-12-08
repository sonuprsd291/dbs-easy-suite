"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Send } from "lucide-react";

type Chat = { open: boolean; recent: { in: boolean; text: string; at: string }[] };

/** Message the job's customer from the business WhatsApp, saved in their chat. Works for technicians too. */
export function JobMessage({ jobId }: { jobId: string }) {
  const [chat, setChat] = useState<Chat | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    const r = await fetch(`/api/repair/jobs/${jobId}/message`);
    if (r.ok) setChat(await r.json());
  }, [jobId]);
  useEffect(() => { void load(); }, [load]);
  if (!chat) return null;
  const send = async () => {
    setBusy(true); setErr("");
    const r = await fetch(`/api/repair/jobs/${jobId}/message`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(j.error || "Could not send"); return; }
    setChat(j); setText("");
  };
  const time = (s: string) => new Date(s).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  return (
    <section className="rounded-2xl border bg-card p-4 space-y-3">
      <h2 className="text-sm font-semibold">Message the customer</h2>
      {chat.recent.length > 0 && (
        <div className="space-y-1.5 max-h-56 overflow-y-auto">
          {chat.recent.map((m, i) => (
            <div key={i} className={`rounded-lg px-2.5 py-1.5 text-xs whitespace-pre-wrap break-words ${m.in ? "bg-muted" : "bg-green-50 dark:bg-green-950/40 ml-6"}`}>
              {m.text.length > 300 ? `${m.text.slice(0, 300)}…` : m.text}
              <span className="block text-[10px] text-muted-foreground mt-0.5">{m.in ? "Customer" : "Us"} · {time(m.at)}</span>
            </div>
          ))}
        </div>
      )}
      {chat.open ? (
        <div className="space-y-2">
          <textarea aria-label="Message to the customer" value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000}
            placeholder="Goes from the business WhatsApp and is saved in the customer's chat" className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-sm" />
          <button type="button" disabled={busy || !text.trim()} onClick={send}
            className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 text-white px-3 py-1.5 text-sm font-medium disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send on WhatsApp
          </button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">The customer hasn&apos;t written in the last 24 hours, so WhatsApp won&apos;t take a typed message. Call them, or ask the branch to send a template.</p>
      )}
      {err && <p role="alert" className="text-xs text-red-600">{err}</p>}
    </section>
  );
}
