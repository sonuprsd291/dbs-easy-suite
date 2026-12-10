"use client";

import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { AI_PROVIDERS, type AiProvider } from "@/lib/ai-providers";
import { SelectField } from "@/components/ui/select-field";

const inp = "w-full rounded-lg border bg-background px-3 py-2 text-sm";
const MASK = "••••••••";

/** Settings → AI: the provider, key and model the suite's AI features use. */
export function AiKeyCard() {
  const [f, setF] = useState({ provider: "gemini" as AiProvider, apiKey: "", model: "", baseUrl: "" });
  const [hasKey, setHasKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    fetch("/api/settings", { cache: "no-store" }).then((r) => r.json()).then((s: Record<string, string>) => {
      setF({ provider: (s["ai.provider"] as AiProvider) || "gemini", apiKey: "", model: s["ai.model"] ?? "", baseUrl: s["ai.baseUrl"] ?? "" });
      setHasKey(s["ai.apiKey"] === MASK);
    }).catch(() => {});
  }, []);
  const p = AI_PROVIDERS.find((x) => x.id === f.provider) ?? AI_PROVIDERS[0];
  async function save() {
    setBusy(true); setNote(null);
    const body: Record<string, string> = { "ai.provider": f.provider, "ai.model": f.model, "ai.baseUrl": f.provider === "custom" ? f.baseUrl : "" };
    if (f.apiKey.trim()) body["ai.apiKey"] = f.apiKey.trim();
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (r.ok) { if (f.apiKey.trim()) setHasKey(true); setF({ ...f, apiKey: "" }); setNote({ ok: true, text: "Saved" }); } else setNote({ ok: false, text: "Couldn't save" });
  }
  async function test() {
    setBusy(true); setNote(null);
    const r = await fetch("/api/ai/test", { method: "POST" });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    setNote(r.ok ? { ok: true, text: `Connected. The model replied: ${j.reply || "(empty)"}` } : { ok: false, text: j.error ?? "Test failed" });
  }
  async function remove() {
    setBusy(true); setNote(null);
    const r = await fetch("/api/ai/key", { method: "DELETE" });
    setBusy(false);
    if (r.ok) { setHasKey(false); setNote({ ok: true, text: "Key removed" }); }
  }
  return (
    <section className="rounded-xl border bg-card p-5 space-y-4">
      <div>
        <h2 className="font-semibold">AI</h2>
        <p className="text-sm text-muted-foreground">The AI model the suite uses for features such as reading bills from a photo or PDF. Bring your own key from any provider; what you send goes to that provider.</p>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">Provider</span>
          <SelectField className={inp} value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value as AiProvider, model: "" })}>{AI_PROVIDERS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</SelectField></label>
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">API key{f.provider === "custom" ? " (if the service needs one)" : ""}</span>
          <input className={inp} type="password" autoComplete="new-password" data-1p-ignore data-lpignore="true" data-bwignore value={f.apiKey} placeholder={hasKey ? "Saved (type to replace)" : "Paste your key"} onChange={(e) => setF({ ...f, apiKey: e.target.value })} /></label>
        {f.provider === "custom" && (
          <label className="block space-y-1"><span className="text-xs text-muted-foreground">Base URL</span>
            <input className={inp} value={f.baseUrl} placeholder="https://openrouter.ai/api/v1" onChange={(e) => setF({ ...f, baseUrl: e.target.value })} /></label>
        )}
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">Model</span>
          <input className={inp} value={f.model} placeholder={p.model ? `${p.model} (default)` : "Model name"} onChange={(e) => setF({ ...f, model: e.target.value })} /></label>
      </div>
      <p className="text-xs text-muted-foreground">{p.hint} {p.site && <a href={p.site} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline">Get a key</a>}</p>
      <div className="flex flex-wrap gap-2">
        <button className="rounded-lg bg-indigo-600 text-white px-3 py-2 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50" disabled={busy} onClick={save}>Save</button>
        <button className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50" disabled={busy || (!hasKey && f.provider !== "custom")} onClick={test}>Test</button>
        {hasKey && <button className="rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50 disabled:opacity-50" disabled={busy} onClick={remove}>Remove key</button>}
      </div>
      {note && <p role={note.ok ? "status" : "alert"} className={`text-sm flex items-center gap-1.5 ${note.ok ? "text-green-600" : "text-red-500"}`}>{note.ok && <CheckCircle2 className="w-4 h-4" />}{note.text}</p>}
    </section>
  );
}
