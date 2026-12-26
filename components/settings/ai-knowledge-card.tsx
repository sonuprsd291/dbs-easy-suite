"use client";

import { useEffect, useState } from "react";
import { FileUp, Loader2, Sparkles } from "lucide-react";
import { aiBtn, aiPost, useAiOn } from "@/components/ui/ai-box";
import { KNOWLEDGE_FIELDS, KNOWLEDGE_MAX, emptyKnowledge, type Knowledge, type KnowledgeField } from "@/lib/ai-knowledge-fields";

type Note = { ok: boolean; text: string } | null;

/** Settings → AI: teach the AI about the business, by typing or by letting it learn from the app, text or a file. */
export function AiKnowledgeCard() {
  const on = useAiOn();
  const [k, setK] = useState<Knowledge | null>(null);
  const [failed, setFailed] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"" | "save" | "own" | "text" | "file">("");
  const [note, setNote] = useState<Note>(null);
  const [paste, setPaste] = useState<string | null>(null);
  const [fresh, setFresh] = useState<KnowledgeField[]>([]);
  useEffect(() => {
    fetch("/api/ai/knowledge", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => setK({ ...emptyKnowledge(), ...j.knowledge })).catch(() => setFailed(true));
  }, []);
  if (failed) return <p role="alert" className="text-sm text-red-500">Couldn&apos;t load what the AI knows. Reload the page.</p>;
  if (!k) return null;

  const over = KNOWLEDGE_FIELDS.some((f) => k[f.id].length > KNOWLEDGE_MAX);
  async function learn(how: "own" | "text" | "file", file?: File) {
    setBusy(how); setNote(null);
    try {
      let form: FormData | undefined;
      if (file) { form = new FormData(); form.append("file", file); form.append("current", JSON.stringify(k)); }
      const { additions } = await aiPost<{ additions: Knowledge }>("/api/ai/knowledge/learn", { current: k, ...(how === "text" ? { text: paste } : {}) }, form);
      const got = KNOWLEDGE_FIELDS.filter((f) => additions[f.id]).map((f) => f.id);
      setFresh(got);
      if (!got.length) { setNote({ ok: true, text: "Nothing new found there." }); return; }
      setK((c) => { const n = { ...c! }; for (const id of got) n[id] = [n[id].trim(), additions[id]].filter(Boolean).join("\n"); return n; });
      setDirty(true);
      if (how === "text") setPaste(null);
      setNote({ ok: true, text: "Added below. Check it, correct anything wrong, then save." });
    } catch (e) { setNote({ ok: false, text: e instanceof Error ? e.message : "Failed" }); }
    finally { setBusy(""); }
  }
  async function save() {
    setBusy("save"); setNote(null);
    const r = await fetch("/api/ai/knowledge", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ knowledge: k }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (r?.ok) { setK(j.knowledge); setDirty(false); setFresh([]); setNote({ ok: true, text: "Saved. The AI uses this from now on." }); }
    else setNote({ ok: false, text: j.error ?? "Couldn't save. Try again." });
    setBusy("");
  }

  return (
    <section className="rounded-xl border bg-card p-4 space-y-4" aria-labelledby="ai-know">
      <div>
        <h2 id="ai-know" className="font-semibold">Teach the AI about your business</h2>
        <p className="text-sm text-muted-foreground">Used in chat and email replies, payment reminders, lead analysis, sales insights and project tasks. It&apos;s sent to your AI provider and can appear in drafts to customers, so leave out anything private.</p>
      </div>
      {on ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={aiBtn} disabled={!!busy} onClick={() => learn("own")}>{busy === "own" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}{busy === "own" ? "Learning…" : "Learn from this app"}</button>
            <button type="button" className={aiBtn} disabled={!!busy} aria-expanded={paste !== null} onClick={() => setPaste(paste === null ? "" : null)}>Paste text</button>
            <label className={`${aiBtn} cursor-pointer focus-within:ring-2 ${busy ? "pointer-events-none opacity-60" : ""}`}>
              {busy === "file" ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}{busy === "file" ? "Reading…" : "Brochure or price list"}
              <input type="file" accept="image/*,application/pdf" className="sr-only" disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void learn("file", f); e.target.value = ""; }} />
            </label>
          </div>
          <p className="text-xs text-muted-foreground">&quot;Learn from this app&quot; reads your business details, branches, item list and recent chat replies by your team. Phone numbers and emails in chats are removed first.</p>
          {paste !== null && (
            <div className="space-y-2">
              <textarea aria-label="Text to learn from" rows={5} maxLength={15000} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Paste your website's About page, a price list, policies…" className="w-full rounded-lg border bg-background px-3 py-2 text-sm" />
              <button type="button" className={aiBtn} disabled={!!busy || paste.trim().length < 20} onClick={() => learn("text")}>{busy === "text" ? "Learning…" : "Learn from this text"}</button>
            </div>
          )}
        </div>
      ) : <p className="text-sm text-muted-foreground">Add an AI model above and it can fill this in for you. You can also type it yourself.</p>}
      {KNOWLEDGE_FIELDS.map((f) => (
        <div key={f.id} className="space-y-1">
          <div className="flex items-center gap-2">
            <label htmlFor={`know-${f.id}`} className="text-sm font-medium">{f.label}</label>
            {fresh.includes(f.id) && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">Check new lines</span>}
            <span className={`ml-auto text-xs ${k[f.id].length > KNOWLEDGE_MAX ? "text-red-500" : "text-muted-foreground"}`}>{k[f.id].length}/{KNOWLEDGE_MAX}</span>
          </div>
          <textarea id={`know-${f.id}`} rows={4} value={k[f.id]} placeholder={f.hint} disabled={!!busy} onChange={(e) => { setK({ ...k, [f.id]: e.target.value }); setDirty(true); }} className="w-full rounded-lg border bg-background px-3 py-2 text-sm" />
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="rounded-lg bg-indigo-600 text-white px-3 py-2 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50" disabled={!!busy || !dirty || over} onClick={save}>{busy === "save" ? "Saving…" : "Save"}</button>
        {note && <span role={note.ok ? "status" : "alert"} className={`text-sm ${note.ok ? "text-green-600" : "text-red-500"}`}>{note.text}</span>}
      </div>
    </section>
  );
}
