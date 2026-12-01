"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Search } from "lucide-react";
import { GST_PROVIDERS, type GstProvider } from "@/lib/gst-lookup-providers";
import { resetGstConfigured } from "@/components/ui/gst-fetch";
import { SelectField } from "@/components/ui/select-field";

const inp = "w-full rounded-lg border bg-background px-3 py-2 text-sm";
const MASK = "••••••••";

/** Settings → GST lookup: which GST API to use, its key, and a test. */
export function GstLookupCard() {
  const [f, setF] = useState({ provider: "gstincheck" as GstProvider, apiKey: "", url: "", header: "" });
  const [hasKey, setHasKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [test, setTest] = useState("");
  const [result, setResult] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    fetch("/api/settings", { cache: "no-store" }).then((r) => r.json()).then((s: Record<string, string>) => {
      setF({ provider: (s["gst.provider"] as GstProvider) || "gstincheck", apiKey: "", url: s["gst.url"] ?? "", header: s["gst.header"] ?? "" });
      setHasKey(s["gst.apiKey"] === MASK);
    }).catch(() => {});
  }, []);
  const p = GST_PROVIDERS.find((x) => x.id === f.provider)!;
  async function save() {
    setBusy(true); setNote(null);
    const body: Record<string, string> = { "gst.provider": f.provider, "gst.url": f.url, "gst.header": f.header };
    if (f.apiKey.trim()) body["gst.apiKey"] = f.apiKey.trim();
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (r.ok) { resetGstConfigured(); if (f.apiKey.trim()) setHasKey(true); setF({ ...f, apiKey: "" }); setNote({ ok: true, text: "Saved" }); } else setNote({ ok: false, text: "Couldn't save" });
  }
  async function run() {
    setBusy(true); setResult(null); setNote(null);
    const r = await fetch(`/api/gst/lookup?gstin=${encodeURIComponent(test.trim())}&fresh=1`, { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (r.ok) setResult(j); else setNote({ ok: false, text: j.error ?? "Lookup failed" });
  }
  return (
    <section className="rounded-xl border bg-card p-5 space-y-4">
      <div>
        <h2 className="font-semibold">GST lookup</h2>
        <p className="text-sm text-muted-foreground">Without a key, GSTIN boxes work for free: they check the number, show its state, PAN and kind of taxpayer, fill details already in your records, and read details you copy from the GST portal. Add a GST API key to get a Fetch button that fills the registered name and address automatically; each GSTIN is fetched once and kept for 30 days.</p>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">Provider</span>
          <SelectField className={inp} value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value as GstProvider })}>{GST_PROVIDERS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</SelectField></label>
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">API key</span>
          <input className={inp} type="password" autoComplete="new-password" data-1p-ignore data-lpignore="true" data-bwignore value={f.apiKey} placeholder={hasKey ? "Saved (type to replace)" : "Paste your key"} onChange={(e) => setF({ ...f, apiKey: e.target.value })} /></label>
        {f.provider === "custom" && <>
          <label className="block space-y-1 sm:col-span-2"><span className="text-xs text-muted-foreground">URL</span>
            <input className={inp} value={f.url} placeholder="https://api.example.com/gst/{gstin}?key={key}" onChange={(e) => setF({ ...f, url: e.target.value })} /></label>
          <label className="block space-y-1"><span className="text-xs text-muted-foreground">Send the key in this header (optional)</span>
            <input className={inp} value={f.header} placeholder="e.g. x-api-key" onChange={(e) => setF({ ...f, header: e.target.value })} /></label>
        </>}
      </div>
      <p className="text-xs text-muted-foreground">{p.hint} {p.site && <a href={p.site} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline">{p.site.replace("https://", "")}</a>}</p>
      <button className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 text-white px-3 py-2 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50" disabled={busy} onClick={save}>Save</button>
      <div className="border-t pt-4 space-y-2">
        <p className="text-sm font-medium">Test it</p>
        <div className="flex gap-2 max-w-md">
          <input className={inp + " uppercase"} value={test} maxLength={15} placeholder="Any GSTIN, e.g. your own" onChange={(e) => setTest(e.target.value.toUpperCase().replace(/\s/g, ""))} />
          <button className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50 shrink-0" disabled={busy || test.length !== 15} onClick={run}><Search className="w-4 h-4" /> Fetch</button>
        </div>
        {result && <div className="rounded-lg bg-muted/50 p-3 text-sm space-y-0.5">
          <p className="font-medium flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-green-600" />{result.legalName}{result.tradeName && result.tradeName !== result.legalName ? ` (${result.tradeName})` : ""}</p>
          <p className="text-muted-foreground">{[result.address, result.city, result.stateName, result.pincode].filter(Boolean).join(", ")}</p>
          <p className="text-muted-foreground">{[result.status, result.type, result.constitution, result.registeredOn && `since ${result.registeredOn}`].filter(Boolean).join(" · ")}</p>
        </div>}
      </div>
      {note && <p role={note.ok ? "status" : "alert"} className={`text-sm ${note.ok ? "text-green-600" : "text-red-500"}`}>{note.text}</p>}
    </section>
  );
}
