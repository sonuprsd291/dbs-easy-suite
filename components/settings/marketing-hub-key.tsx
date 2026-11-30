"use client";

import { useEffect, useState } from "react";

/** CRM → Settings → Website tracking: the read-only key the agency's Marketing Hub uses to see lead sources and sales. */
export function MarketingHubKey() {
  const [info, setInfo] = useState<{ exists: boolean; createdAt: string | null } | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
    fetch("/api/marketing/key").then((r) => r.json()).then((d) => setInfo(d)).catch(() => setInfo({ exists: false, createdAt: null }));
  }, []);

  async function create() {
    if (info?.exists && !window.confirm("Make a new key? The Marketing Hub stops syncing until you paste the new one there.")) return;
    setBusy(true);
    const d = await fetch("/api/marketing/key", { method: "POST" }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (d?.key) { setKey(d.key); setInfo({ exists: true, createdAt: d.createdAt }); setCopied(false); }
  }
  async function revoke() {
    if (!window.confirm("Remove the key? The Marketing Hub can no longer read lead sources.")) return;
    setBusy(true);
    const d = await fetch("/api/marketing/key", { method: "DELETE" }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (d) { setInfo(d); setKey(null); }
  }
  async function copy() {
    if (!key) return;
    try { await navigator.clipboard.writeText(key); setCopied(true); } catch { /* select manually */ }
  }

  return (
    <div className="rounded-xl border bg-card p-6 space-y-4">
      <div>
        <h2 className="text-base font-semibold">Marketing Hub</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          Lets your marketing agency&apos;s Marketing Hub see which campaign, ad, keyword or WhatsApp ad brought each lead, and which became sales.
          It reads sources, stages and invoiced amounts only — never names, phone numbers, emails or messages — and can&apos;t change anything.
        </p>
      </div>
      {key ? (
        <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:bg-amber-950/30">
          <p className="font-medium">Copy this key now. It won&apos;t be shown again.</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-background px-2 py-1 text-xs">{key}</code>
            <button onClick={copy} className="text-xs text-indigo-600 hover:underline">{copied ? "Copied ✓" : "Copy"}</button>
          </div>
          <p className="text-xs text-muted-foreground">In the Marketing Hub: Client settings → Leads &amp; listings → DBS Business Suite. Address: <code>{origin}</code></p>
        </div>
      ) : (
        <p className="text-sm">{info === null ? "…" : info.exists ? `A key is active (made ${info.createdAt ? new Date(info.createdAt).toLocaleDateString("en-IN", { dateStyle: "medium" }) : "earlier"}).` : "No key yet."}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <button onClick={create} disabled={busy} className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50">{info?.exists ? "Make a new key" : "Create key"}</button>
        {info?.exists && <button onClick={revoke} disabled={busy} className="rounded-md border px-3 py-1.5 text-sm disabled:opacity-50">Remove key</button>}
      </div>
    </div>
  );
}
