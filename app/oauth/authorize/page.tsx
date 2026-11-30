"use client";

import { useEffect, useState } from "react";
import { Check, ShieldCheck } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";

type Info = { app: string; redirectHost: string; user: { name: string; email: string }; writesAllowed: boolean; wantsWrite: boolean };

/** OAuth consent: an AI assistant (e.g. Claude) asks to use this workspace as the signed-in person */
export default function AuthorizePage() {
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [write, setWrite] = useState(false);

  useEffect(() => {
    fetch(`/api/oauth/authorize${window.location.search}`, { cache: "no-store" })
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (r.ok) { setInfo(d); setWrite(!!d.wantsWrite && !!d.writesAllowed); } else setError(d.error || "This request isn't valid"); })
      .catch(() => setError("Could not reach the workspace"));
  }, []);

  async function answer(approve: boolean) {
    setBusy(true); setError("");
    const r = await fetch("/api/oauth/authorize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: window.location.search.slice(1), approve, write }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (r?.ok && d.redirect) { window.location.href = d.redirect; return; }
    setBusy(false); setError(d.error || "Could not finish connecting");
  }

  return (
    <AuthShell title="Connect an AI assistant" subtitle={info ? `${info.app} wants to use this workspace as you` : "Checking the request…"}>
      {error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 px-3 py-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
      {info && (
        <div className="space-y-4">
          <div className="rounded-xl border bg-card p-4 text-sm space-y-3">
            <p className="flex items-center gap-2 font-medium"><ShieldCheck className="w-4 h-4 text-indigo-600" /> {info.app} will be able to:</p>
            <ul className="space-y-1.5 text-muted-foreground">
              {["Read the leads, contacts, quotes, invoices and tasks you can see", ...(write ? ["Create and update them for you (it asks you first)"] : []), "Only what your role allows; nothing more"].map((t) => (
                <li key={t} className="flex gap-2"><Check className="w-4 h-4 shrink-0 mt-0.5 text-green-600" />{t}</li>
              ))}
            </ul>
            {info.writesAllowed ? (
              <label className="flex items-start gap-2.5 rounded-lg border px-3 py-2.5 cursor-pointer hover:bg-muted/50">
                <input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} className="mt-0.5 w-4 h-4 accent-indigo-600" />
                <span><span className="block font-medium text-foreground">Allow changes</span><span className="block text-xs text-muted-foreground">Add leads, notes and tasks, move stages, draft quotes and invoices, record payments. Leave off for read-only.</span></span>
              </label>
            ) : <p className="text-xs text-muted-foreground">Read-only: your admin has switched off changes through AI assistants.</p>}
            <p className="text-xs text-muted-foreground border-t pt-3">Signed in as <span className="font-medium text-foreground">{info.user.name}</span> ({info.user.email}). You&apos;ll return to {info.redirectHost}. Disconnect any time on My account.</p>
          </div>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => answer(false)} className="flex-1 h-10 rounded-lg border text-sm font-medium hover:bg-muted disabled:opacity-50">Cancel</button>
            <button type="button" disabled={busy} onClick={() => answer(true)} className="flex-1 h-10 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">{busy ? "Connecting…" : "Allow"}</button>
          </div>
        </div>
      )}
    </AuthShell>
  );
}
