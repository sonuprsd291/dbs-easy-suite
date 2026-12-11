"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, CheckCircle2, Plus, RefreshCw, Trash2 } from "lucide-react";
import { AI_MAX_SLOTS, AI_PROVIDERS, aiProvider, type AiModelInfo, type AiProvider } from "@/lib/ai-providers";
import { SelectField } from "@/components/ui/select-field";

const inp = "w-full rounded-lg border bg-background px-3 py-2 text-sm";
type Row = { key: string; from: number | null; provider: AiProvider; model: string; baseUrl: string; apiKey: string; hasKey: boolean };
type Saved = { slot: number; provider: AiProvider; model: string; baseUrl: string; hasKey: boolean };
type Note = { ok: boolean; text: string } | null;
type List = { loading?: boolean; models?: AiModelInfo[]; error?: string };
const READS: Record<AiModelInfo["reads"], string> = { "photos+pdf": "Reads photos and PDFs", photos: "Photos only", unknown: "May not read bills" };
const TYPE = "__type__";
let seq = 0;
const fromSaved = (s: Saved): Row => ({ key: `r${seq++}`, from: s.slot, provider: s.provider, model: s.model === aiProvider(s.provider).model ? "" : s.model, baseUrl: s.baseUrl === aiProvider(s.provider).baseUrl ? "" : s.baseUrl, apiKey: "", hasKey: s.hasKey });
const blank = (p: AiProvider = "gemini"): Row => ({ key: `r${seq++}`, from: null, provider: p, model: "", baseUrl: "", apiKey: "", hasKey: false });

/** Settings → AI: the models the suite's AI features use, tried in order (free, local, paid…). */
export function AiKeyCard() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [tests, setTests] = useState<Record<string, Note>>({});
  // Each row's model list from its provider, and rows where the name is typed instead
  const [lists, setLists] = useState<Record<string, List>>({});
  const [typed, setTyped] = useState<Record<string, boolean>>({});
  async function loadModels(r: Row) {
    const info = aiProvider(r.provider);
    if (info.needsKey && info.id !== "openrouter" && !r.apiKey.trim() && !r.hasKey) return;
    setLists((l) => ({ ...l, [r.key]: { loading: true } }));
    const res = await fetch("/api/ai/models", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider: r.provider, apiKey: r.apiKey, baseUrl: r.baseUrl, slot: r.from }) }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : {};
    setLists((l) => ({ ...l, [r.key]: res?.ok ? { models: j.models ?? [] } : { error: j.error ?? "Couldn't list models" } }));
  }
  const apply = (slots: Saved[]) => {
    const rs = slots.length ? slots.map(fromSaved) : [blank()];
    setRows(rs); setDirty(false); setLoaded(true); setLists({}); setTyped({});
    for (const r of rs) void loadModels(r);
  };
  useEffect(() => { fetch("/api/ai", { cache: "no-store" }).then((r) => r.json()).then((j) => apply(j.slots ?? [])).catch(() => setLoaded(true)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (i: number, p: Partial<Row>) => { setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r))); setDirty(true); };
  const move = (i: number, d: -1 | 1) => { const n = [...rows]; [n[i], n[i + d]] = [n[i + d], n[i]]; setRows(n); setDirty(true); };
  async function save(): Promise<boolean> {
    setBusy(true); setNote(null);
    const body = { slots: rows.map((r) => { const info = aiProvider(r.provider); return { from: r.from, provider: r.provider, model: r.model.trim() || info.model, baseUrl: r.baseUrl.trim() || info.baseUrl || "", apiKey: r.apiKey.trim() }; }) };
    const res = await fetch("/api/ai", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (!res.ok) { setNote({ ok: false, text: "Couldn't save" }); return false; }
    apply((await res.json()).slots ?? []); setTests({}); setNote({ ok: true, text: "Saved" });
    return true;
  }
  async function test(i: number) {
    if (dirty && !(await save())) return;
    const slot = i + 1, k = `s${slot}`;
    setTests((t) => ({ ...t, [k]: { ok: true, text: "Testing…" } }));
    const r = await fetch("/api/ai/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slot }) });
    const j = await r.json().catch(() => ({}));
    setTests((t) => ({ ...t, [k]: r.ok ? { ok: true, text: `Works. It replied: ${j.reply || "(empty)"}` } : { ok: false, text: j.error ?? "Test failed" } }));
  }

  if (!loaded) return <div className="skeleton h-64 rounded-xl" />;
  return (
    <section className="rounded-xl border bg-card p-5 space-y-4">
      <div>
        <h2 className="font-semibold">AI models</h2>
        <p className="text-sm text-muted-foreground">Used for features such as reading bills from a photo or PDF. Add one or more: they&apos;re tried in this order, and if one fails (no answer, free quota used up, can&apos;t read the file) the next one is used. A common setup: a free model first, a local one next, a paid one last. What you send goes to that provider.</p>
      </div>
      <ol className="space-y-3">
        {rows.map((r, i) => {
          const info = aiProvider(r.provider), t = tests[`s${i + 1}`];
          return (
            <li key={r.key} className="rounded-xl border p-3 space-y-3">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">{i === 0 ? "1. First choice" : `${i + 1}. If the one above fails`}</span>
                {info.tag && <span className={`text-[11px] rounded-full px-2 py-0.5 ${info.tag === "Paid" ? "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"}`}>{info.tag}</span>}
                <span className="ml-auto flex items-center">
                  <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="p-1.5 rounded hover:bg-muted disabled:opacity-30"><ArrowUp className="w-4 h-4" /></button>
                  <button type="button" aria-label="Move down" disabled={i === rows.length - 1} onClick={() => move(i, 1)} className="p-1.5 rounded hover:bg-muted disabled:opacity-30"><ArrowDown className="w-4 h-4" /></button>
                  <button type="button" aria-label="Remove this model" onClick={() => { setRows(rows.length === 1 ? [blank()] : rows.filter((_, j) => j !== i)); setDirty(true); }} className="p-1.5 rounded hover:bg-muted text-red-600"><Trash2 className="w-4 h-4" /></button>
                </span>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block space-y-1"><span className="text-xs text-muted-foreground">Provider</span>
                  <SelectField className={inp} value={r.provider} onChange={(e) => { const p = e.target.value as AiProvider; change(i, { provider: p, model: "", baseUrl: "", apiKey: "", hasKey: false }); setLists((l) => ({ ...l, [r.key]: {} })); void loadModels({ ...r, provider: p, model: "", baseUrl: "", apiKey: "", hasKey: false }); }}>
                    {AI_PROVIDERS.map((x) => <option key={x.id} value={x.id}>{x.label}{x.tag ? ` · ${x.tag}` : ""}</option>)}</SelectField></label>
                <label className="block space-y-1"><span className="text-xs text-muted-foreground">API key{info.needsKey ? "" : " (if it needs one)"}</span>
                  <input className={inp} type="password" autoComplete="new-password" data-1p-ignore data-lpignore="true" data-bwignore value={r.apiKey}
                    placeholder={r.hasKey ? "Saved (type to replace)" : info.needsKey ? "Paste your key" : "Not needed for most"} onChange={(e) => change(i, { apiKey: e.target.value })} onBlur={() => { if (r.apiKey.trim()) void loadModels(r); }} /></label>
                {(info.needsUrl || info.id === "custom") && (
                  <label className="block space-y-1"><span className="text-xs text-muted-foreground">Address (base URL)</span>
                    <input className={inp} value={r.baseUrl} placeholder={info.baseUrl ?? "https://api.example.com/v1"} onChange={(e) => change(i, { baseUrl: e.target.value })} onBlur={() => void loadModels(r)} /></label>
                )}
                <ModelPick row={r} list={lists[r.key]} typed={!!typed[r.key]} onType={(v) => setTyped((t) => ({ ...t, [r.key]: v }))} onPick={(m) => change(i, { model: m })} onReload={() => loadModels(r)} />
              </div>
              <p className="text-xs text-muted-foreground">{info.hint} {info.site && <a href={info.site} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline">{info.id === "ollama" ? "Vision models" : "Get a key"}</a>}</p>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50" disabled={busy || t?.text === "Testing…"} onClick={() => test(i)}>{dirty ? "Save and test" : "Test"}</button>
                {t && <span role={t.ok ? "status" : "alert"} className={`text-sm flex items-center gap-1 ${t.ok ? "text-green-600" : "text-red-500"}`}>{t.ok && t.text !== "Testing…" && <CheckCircle2 className="w-4 h-4" />}{t.text}</span>}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        {rows.length < AI_MAX_SLOTS && <button type="button" className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted" onClick={() => { setRows([...rows, blank(rows.some((r) => r.provider === "ollama") ? "anthropic" : "ollama")]); setDirty(true); }}><Plus className="w-4 h-4" /> Add a fallback model</button>}
        <button className="rounded-lg bg-indigo-600 text-white px-3 py-2 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50" disabled={busy || !dirty} onClick={save}>Save</button>
        {note && <span role={note.ok ? "status" : "alert"} className={`text-sm ${note.ok ? "text-green-600" : "text-red-500"}`}>{note.text}</span>}
      </div>
    </section>
  );
}

/** Model: a list from the provider (only models that can read bills here, with what each can do), or a typed name. */
function ModelPick({ row, list, typed, onType, onPick, onReload }: { row: Row; list?: List; typed: boolean; onType: (v: boolean) => void; onPick: (m: string) => void; onReload: () => void }) {
  const info = aiProvider(row.provider);
  const current = row.model || info.model;
  const models = list?.models ?? [];
  const sel = models.find((m) => m.id === current);
  const good = models.filter((m) => m.recommended), rest = models.filter((m) => !m.recommended);
  const opt = (m: AiModelInfo) => <option key={m.id} value={m.id}>{m.name}{m.name !== m.id ? ` (${m.id})` : ""} · {m.reads === "photos+pdf" ? "photos + PDFs" : m.reads === "photos" ? "photos" : "?"}{m.tier ? ` · ${m.tier}` : ""}{m.preview ? " · preview" : ""}</option>;
  return (
    <div className="space-y-1 sm:col-span-2">
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground">Model</span>
        {list?.loading ? <span className="text-xs text-muted-foreground">Loading models…</span>
          : <button type="button" className="text-xs text-indigo-600 hover:underline inline-flex items-center gap-1" onClick={onReload}><RefreshCw className="w-3 h-3" /> {models.length ? "Refresh list" : "Show models"}</button>}
        {models.length > 0 && <button type="button" className="text-xs text-muted-foreground hover:underline ml-auto" onClick={() => onType(!typed)}>{typed ? "Pick from the list" : "Type a name instead"}</button>}
      </div>
      {models.length > 0 && !typed ? (
        <SelectField className={inp} aria-label="Model" value={sel ? current : ""} onChange={(e) => (e.target.value === TYPE ? onType(true) : onPick(e.target.value))}>
          {!sel && <option value="">{current ? `${current} — not offered now, pick another` : "Choose a model"}</option>}
          {good.length > 0 && <optgroup label="Good for reading bills">{good.map(opt)}</optgroup>}
          {rest.length > 0 && <optgroup label="Also works">{rest.map(opt)}</optgroup>}
          <option value={TYPE}>Type a model name…</option>
        </SelectField>
      ) : (
        <input className={inp} aria-label="Model" value={row.model} placeholder={info.model ? `${info.model} (default)` : info.modelHint ?? "Model name"} onChange={(e) => onPick(e.target.value)} />
      )}
      {sel ? (
        <p className="text-xs flex flex-wrap items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 ${sel.reads === "photos+pdf" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300" : "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"}`}>{READS[sel.reads]}</span>
          {sel.tier && <span className="rounded-full px-2 py-0.5 bg-muted">{sel.tier}</span>}
          <span className="rounded-full px-2 py-0.5 bg-muted">{sel.speed}</span>
          {sel.preview && <span className="rounded-full px-2 py-0.5 bg-muted">Preview: may change</span>}
          <span className="text-muted-foreground">{sel.note}</span>
        </p>
      ) : list?.error ? <p role="alert" className="text-xs text-red-500">{list.error}</p>
        : models.length === 0 && list?.models ? <p className="text-xs text-muted-foreground">Your key works, but this provider lists no models. Type a model name instead.</p> : null}
    </div>
  );
}
