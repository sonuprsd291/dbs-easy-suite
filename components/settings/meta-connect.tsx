"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { WhatsAppIcon } from "@/components/inbox/channel-icons";

/** Facebook's "f" mark for the sign-in button */
const FbMark = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden><path fill="currentColor" d="M24 12a12 12 0 1 0-13.9 11.9v-8.4H7.1V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12z" /></svg>
);

/** Sends the admin to the DBS connect service to sign in with Facebook */
export function ConnectButton({ kind, label }: { kind: "facebook" | "whatsapp"; label: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function go() {
    setBusy(true); setErr("");
    const r = await fetch("/api/meta-connect/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (r?.ok && d.url) { window.location.href = d.url; return; }
    setBusy(false); setErr(d.error || "Couldn't start. Try again.");
  }
  return (
    <div className="space-y-1.5">
      <button type="button" onClick={go} disabled={busy}
        className="inline-flex items-center justify-center gap-2.5 h-11 px-5 rounded-lg bg-[#1877F2] hover:bg-[#166fe0] text-white text-sm font-semibold disabled:opacity-70 shadow-sm">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : kind === "whatsapp" ? <WhatsAppIcon className="w-5 h-5" /> : <FbMark />} {label}
      </button>
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
    </div>
  );
}

/** Core settings → WhatsApp: one-click setup (Embedded Signup) above the manual fields */
export function WhatsAppConnectCard() {
  return (
    <div className="rounded-xl border bg-card p-5 space-y-3">
      <div>
        <h2 className="text-base font-semibold">Connect WhatsApp</h2>
        <p className="text-sm text-muted-foreground">Sign in with Facebook, pick or create your WhatsApp Business account and verify your number. Tokens, webhooks and the app are set up for you.</p>
      </div>
      <ConnectButton kind="whatsapp" label="Connect with Facebook" />
      <p className="text-xs text-muted-foreground">Already set up by hand? It keeps working; the fields below are the manual way.</p>
    </div>
  );
}
