"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";

type S = Record<string, string>;
const FIELDS = ["messages", "history", "smb_message_echoes", "smb_app_state_sync"];

/** Settings → WhatsApp: for a number shared with the WhatsApp Business app, shows the chat-history import and what to switch on in Meta. */
export function WhatsAppHistoryCard() {
  const [s, setS] = useState<S | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(async () => {
    setBusy(true);
    const r = await fetch("/api/settings", { cache: "no-store" }).catch(() => null);
    if (r?.ok) setS(await r.json());
    setBusy(false);
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 10000);
    return () => clearInterval(t);
  }, [load]);

  async function start() {
    setAsking(true); setMsg(null);
    const r = await fetch("/api/whatsapp/sync", { method: "POST" }).catch(() => null);
    const d = await r?.json().catch(() => ({}));
    setAsking(false);
    setMsg(r?.ok ? { ok: true, text: "Requested. Keep the WhatsApp Business app open on the phone and approve sharing history if it asks. Messages start arriving in a few minutes." } : { ok: false, text: d?.error || "Could not reach WhatsApp" });
    void load();
  }

  const msgs = Number(s?.["wa.history.messages"] || 0);
  const chats = Number(s?.["wa.history.chats"] || 0);
  const progress = s?.["wa.history.progress"];
  const error = s?.["wa.history.error"];
  const last = s?.["wa.history.lastAt"];
  const done = progress !== undefined && Number(progress) >= 100;
  const when = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");

  return (
    <div className="rounded-xl border bg-card p-6 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">WhatsApp Business app sync</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            If this number is also used in the WhatsApp Business app on a phone, the CRM keeps the old chat history and the messages your team sends from the phone.
            Imported chats keep their original dates, don&apos;t notify anyone and don&apos;t create leads (a chat only links to a lead with the same phone number).
          </p>
        </div>
        <button onClick={load} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm hover:bg-muted shrink-0">
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Refresh
        </button>
      </div>

      <div className="rounded-lg border p-4 text-sm space-y-1">
        {!s ? <div className="skeleton h-10 rounded" /> : error ? (
          <p className="text-amber-600 dark:text-amber-400">History wasn&apos;t shared: {error}</p>
        ) : msgs === 0 && progress === undefined ? (
          <p className="text-muted-foreground">No chat history received yet. It arrives in the minutes after the phone approves sharing history.</p>
        ) : (
          <>
            <p className="font-medium">{done ? "History import finished" : "Importing history…"}{progress !== undefined && ` (${progress}%)`}</p>
            <p className="text-muted-foreground">{msgs.toLocaleString("en-IN")} messages from {chats.toLocaleString("en-IN")} chats{last ? ` · last update ${when(last)}` : ""}</p>
          </>
        )}
      </div>

      <div className="space-y-2">
        <button onClick={start} disabled={asking} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 text-white px-3 py-2 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">
          {asking && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Start history sync
        </button>
        <p className="text-xs text-muted-foreground">Asks Meta to send the old chats and contacts. Meta allows this once, within 24 hours of connecting the number. Switch on the webhook fields below first.</p>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-green-600" : "text-red-500"}`}>{msg.text}</p>}
      </div>

      <div className="text-sm space-y-1.5">
        <p className="font-medium">Before you share history, switch these on</p>
        <p className="text-muted-foreground">Meta for Developers → your app → WhatsApp → Configuration → Webhook fields → Subscribe:</p>
        <p className="flex flex-wrap gap-1.5">{FIELDS.map((f) => <code key={f} className="rounded bg-muted px-2 py-0.5 text-xs">{f}</code>)}</p>
        <p className="text-xs text-muted-foreground">Meta sends the history once, right after onboarding. If the 24 hours have passed or it was already used, disconnect the number in the WhatsApp Business app (Settings → Account → Business Platform) and connect it again.</p>
      </div>
    </div>
  );
}
