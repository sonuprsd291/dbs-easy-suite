"use client";

import { useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import { aiBtn, aiPost, useAiOn } from "@/components/ui/ai-box";

type Draft = { title: string; description: string; priority: string; days: number; on: boolean };
const dayISO = (days: number) => { const d = new Date(Date.now() + days * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/** Project page: paste a brief (client email, scope, meeting notes) → AI task list → tick the ones to keep → added to the board. */
export function ProjectAi({ projectId, onAdd }: { projectId: string; onAdd: (v: { title: string; description?: string; priority?: string; dueDate?: string }) => Promise<boolean> }) {
  const on = useAiOn();
  const [open, setOpen] = useState(false);
  const [brief, setBrief] = useState("");
  const [list, setList] = useState<Draft[] | null>(null);
  const [busy, setBusy] = useState<"" | "think" | "add">("");
  const [err, setErr] = useState("");
  if (!on) return null;
  if (!open) return <button type="button" className={aiBtn} onClick={() => setOpen(true)}><Sparkles className="w-4 h-4" /> Tasks from a brief</button>;
  async function make() {
    setBusy("think"); setErr("");
    try { setList((await aiPost<{ tasks: Omit<Draft, "on">[] }>(`/api/ai/project-tasks/${projectId}`, { brief })).tasks.map((t) => ({ ...t, on: true }))); }
    catch (e) { setErr(e instanceof Error ? e.message : "Failed"); }
    finally { setBusy(""); }
  }
  async function add() {
    if (!list) return;
    setBusy("add"); setErr("");
    let n = 0;
    for (const t of list.filter((x) => x.on)) {
      if (await onAdd({ title: t.title, description: t.description || undefined, priority: t.priority, dueDate: t.days ? dayISO(t.days) : undefined })) n++;
    }
    setBusy("");
    if (n) { setOpen(false); setList(null); setBrief(""); } else setErr("Nothing was added");
  }
  const picked = list?.filter((t) => t.on).length ?? 0;
  return (
    <section className="basis-full rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 space-y-2.5 dark:border-indigo-900 dark:bg-indigo-950/30">
      <div className="flex items-center gap-2"><Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-300" /><h3 className="text-sm font-semibold flex-1">Tasks from a brief</h3>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="p-1 rounded-md hover:bg-accent"><X className="w-4 h-4" /></button></div>
      {!list ? (
        <>
          <textarea data-no-ai className="w-full rounded-lg border bg-background p-2.5 text-sm" rows={5} value={brief} onChange={(e) => setBrief(e.target.value)} maxLength={6000}
            placeholder="Paste the client's email, the scope of work or your meeting notes. The AI turns it into tasks you can tick and add." aria-label="Brief" />
          <button type="button" className={aiBtn} onClick={make} disabled={!!busy || brief.trim().length < 10}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}{busy ? "Thinking…" : "Make tasks"}</button>
        </>
      ) : (
        <>
          <ul className="space-y-1.5">
            {list.map((t, i) => (
              <li key={i} className="flex items-start gap-2 rounded-lg border bg-card p-2">
                <input type="checkbox" className="mt-1" checked={t.on} aria-label={`Add ${t.title}`} onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
                <div className="min-w-0 flex-1">
                  <input data-no-ai className="w-full bg-transparent text-sm font-medium outline-none" value={t.title} aria-label="Task title" onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                  {t.description && <p className="text-xs text-muted-foreground">{t.description}</p>}
                  <p className="text-[11px] text-muted-foreground capitalize">{t.priority}{t.days ? ` · due in ${t.days} day${t.days === 1 ? "" : "s"}` : ""}</p>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-sm font-medium text-white disabled:opacity-60" onClick={add} disabled={!!busy || !picked}>
              {busy === "add" && <Loader2 className="w-4 h-4 animate-spin" />}Add {picked} task{picked === 1 ? "" : "s"}</button>
            <button type="button" className="text-sm text-muted-foreground hover:text-foreground" onClick={() => setList(null)}>Change the brief</button>
          </div>
          <p className="text-[11px] text-muted-foreground">Written by AI. Check before you add.</p>
        </>
      )}
      {err && <p className="text-xs text-red-600">{err}</p>}
    </section>
  );
}
