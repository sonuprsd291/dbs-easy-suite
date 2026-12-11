"use client";

import { usePublicConfig } from "@/components/auth/use-public-config";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ListChecks, Loader2, Plus, Trash2 } from "lucide-react";
import { WaTemplateSelect } from "./wa-template-select";
import { DEFAULT_FLOW, SAVE_LABELS, askText, parseFlow, sid, type FlowConfig, type FlowKind, type FlowStep } from "@/lib/wa-flow-rules";
import { SelectField } from "@/components/ui/select-field";

const field = "rounded-lg border bg-background px-2.5 py-1.5 text-sm";
const KINDS: { value: FlowKind; label: string }[] = [
  { value: "text", label: "Any text" }, { value: "pin", label: "6-digit PIN" }, { value: "email", label: "Email" }, { value: "choice", label: "Pick from a list" },
];
const kindFor = (save: string): FlowKind => (save === "zip" ? "pin" : save === "email" ? "email" : "text");

/** Settings → WhatsApp: ask new contacts a few questions, one at a time, and fill in the lead. */
export function WhatsAppFlowCard() {
  // Checking a PIN against the branches' areas comes with PIN routing (Repair Service pack)
  const pinAreas = usePublicConfig().modules.includes("repair");
  const [cfg, setCfg] = useState<FlowConfig>(DEFAULT_FLOW);
  const [custom, setCustom] = useState<{ key: string; label: string; type: string; options?: string[] }[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/settings", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("/api/custom-fields", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).catch(() => []),
    ]).then(([s, f]) => {
      if (s?.["wa.flow"]) setCfg(parseFlow(s["wa.flow"]));
      if (Array.isArray(f)) setCustom(f);
      setLoaded(true);
    });
  }, []);

  const set = (p: Partial<FlowConfig>) => setCfg((c) => ({ ...c, ...p }));
  const setStep = (id: string, p: Partial<FlowStep>) => set({ steps: cfg.steps.map((s) => (s.id === id ? { ...s, ...p } : s)) });
  const move = (i: number, by: number) => { const s = [...cfg.steps]; const [x] = s.splice(i, 1); s.splice(i + by, 0, x); set({ steps: s }); };
  const saveOpts = [...Object.entries(SAVE_LABELS).map(([value, label]) => ({ value, label })), ...custom.map((f) => ({ value: `custom:${f.key}`, label: `${f.label} (custom)` }))];

  const cur = cfg;
  async function save(next?: FlowConfig): Promise<boolean> {
    const cfg = next ?? cur;
    if (cfg.steps.some((s) => !s.ask.trim())) { setNote({ ok: false, text: "Every question needs some text." }); return false; }
    if (cfg.steps.some((s) => s.kind === "choice" && s.options.filter(Boolean).length < 2)) { setNote({ ok: false, text: "A pick-from-a-list question needs at least two choices." }); return false; }
    setBusy(true); setNote(null);
    const clean: FlowConfig = { ...cfg, steps: cfg.steps.slice(0, 10).map((s) => ({ ...s, ask: s.ask.trim().slice(0, 600), options: s.kind === "choice" ? s.options.map((o) => o.trim()).filter(Boolean).slice(0, 10) : [] })),
      done: cfg.done.trim().slice(0, 600), doneNoBranch: cfg.doneNoBranch.trim().slice(0, 600), nudge: { ...cfg.nudge, text: cfg.nudge.text.trim().slice(0, 300), after: Math.min(1440, Math.max(5, Number(cfg.nudge.after) || 30)), max: Math.min(5, Math.max(0, Number(cfg.nudge.max) || 0)) } };
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ "wa.flow": JSON.stringify(clean) }) }).catch(() => null);
    setBusy(false);
    if (r?.ok) setCfg(clean);
    setNote(r?.ok ? { ok: true, text: clean.on ? "Saved. New WhatsApp contacts get the questions from now on." : "Saved. The questions are switched off." } : { ok: false, text: "Could not save. Try again." });
    return !!r?.ok;
  }

  return (
    <div className="rounded-xl border bg-card p-5 space-y-5">
      <div className="flex items-start gap-3">
        <ListChecks className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0" />
        <div>
          <h2 className="text-base font-semibold">Question flow</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Ask new contacts a few questions, one at a time, and fill in their lead as they answer.{pinAreas && <> The PIN code sends the lead to its branch straight away, and the last message gives them their branch&apos;s contact.</>} When someone on your team replies in the chat, the questions stop.</p>
        </div>
      </div>

      {!loaded ? <div className="skeleton h-40 rounded" /> : (<>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" role="switch" className="switch" checked={cfg.on} onChange={(e) => { const v = e.target.checked; set({ on: v }); void save({ ...cfg, on: v }).then((ok) => { if (!ok) set({ on: !v }); }); }} /> Ask these questions</label>
          <label className="flex items-center gap-2 text-sm">Ask
            <SelectField aria-label="Who gets the questions" className={field} value={cfg.who} onChange={(e) => set({ who: e.target.value as FlowConfig["who"] })}>
              <option value="new">people messaging for the first time</option>
              <option value="unanswered">anyone with an answer still missing</option>
            </SelectField>
          </label>
        </div>

        <ol className="space-y-2">
          {cfg.steps.map((s, i) => (
            <li key={s.id} className="rounded-lg border p-3 space-y-2">
              <div className="flex items-start gap-2">
                <span className="mt-1.5 grid place-items-center w-5 h-5 rounded-full bg-muted text-[11px] font-semibold tabular-nums shrink-0">{i + 1}</span>
                <textarea rows={2} maxLength={600} aria-label={`Question ${i + 1}`} className={field + " flex-1 min-w-0 resize-y"} value={s.ask} onChange={(e) => setStep(s.id, { ask: e.target.value })} />
                <div className="flex flex-col">
                  <button aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="p-1 rounded hover:bg-muted disabled:opacity-30"><ArrowUp className="w-3.5 h-3.5" /></button>
                  <button aria-label="Move down" disabled={i === cfg.steps.length - 1} onClick={() => move(i, 1)} className="p-1 rounded hover:bg-muted disabled:opacity-30"><ArrowDown className="w-3.5 h-3.5" /></button>
                </div>
                <button aria-label="Remove question" onClick={() => set({ steps: cfg.steps.filter((x) => x.id !== s.id) })} className="p-1.5 rounded text-muted-foreground hover:text-red-600 hover:bg-muted"><Trash2 className="w-4 h-4" /></button>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pl-7 text-sm">
                <label className="flex items-center gap-1.5">Save to
                  <SelectField aria-label="Save answer to" className={field} value={s.save} onChange={(e) => { const save = e.target.value as FlowStep["save"]; const cf = custom.find((f) => `custom:${f.key}` === save); setStep(s.id, { save, kind: cf?.options?.length ? "choice" : kindFor(save), options: cf?.options?.length ? cf.options : s.options }); }}>
                    {saveOpts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </SelectField>
                </label>
                <label className="flex items-center gap-1.5">Answer
                  <SelectField aria-label="Answer type" className={field} value={s.kind} onChange={(e) => setStep(s.id, { kind: e.target.value as FlowKind })}>
                    {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                  </SelectField>
                </label>
                <label className="flex items-center gap-1.5"><input type="checkbox" role="switch" className="switch" checked={s.optional} onChange={(e) => setStep(s.id, { optional: e.target.checked })} /> They can reply SKIP</label>
                {s.kind === "pin" && pinAreas && <label className="flex items-center gap-1.5"><input type="checkbox" role="switch" className="switch" checked={!!s.inArea} onChange={(e) => setStep(s.id, { inArea: e.target.checked })} /> Must be in one of your branches&apos; areas</label>}
              </div>
              {s.kind === "choice" && (
                <div className="pl-7 space-y-1">
                  <input aria-label="Choices" className={field + " w-full"} placeholder="Laptop, Desktop, Printer, Other" value={s.options.join(", ")} onChange={(e) => setStep(s.id, { options: e.target.value.split(",").map((o) => o.trimStart()) })} />
                  <p className="text-xs text-muted-foreground">Separate with commas. They reply with the number.</p>
                </div>
              )}
              {s.kind === "choice" && s.options.filter(Boolean).length > 1 && <pre className="ml-7 whitespace-pre-wrap rounded-lg bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs font-sans">{askText({ ...s, options: s.options.filter(Boolean) })}</pre>}
            </li>
          ))}
        </ol>
        {pinAreas && cfg.steps.some((s) => s.kind === "pin" && s.inArea) && (
          <div className="space-y-1"><p className="text-sm">When the PIN isn&apos;t in any branch&apos;s area</p>
            <textarea rows={2} maxLength={400} aria-label="PIN not served message" className={field + " w-full resize-y"} value={cfg.notServed} onChange={(e) => set({ notServed: e.target.value })} /></div>
        )}
        {cfg.steps.length < 10 && <button onClick={() => set({ steps: [...cfg.steps, { id: sid(), ask: "", save: "note", kind: "text", options: [], optional: false }] })} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium hover:bg-muted"><Plus className="w-3.5 h-3.5" /> Add question</button>}
        <p className="text-xs text-muted-foreground">Questions the lead has already answered (say, an email from a Meta form) are skipped. A wrong PIN or email is asked again twice, then kept as a note.</p>

        <section className="space-y-2">
          <h3 className="text-sm font-medium">Last message</h3>
          {pinAreas && <>
          <textarea rows={2} maxLength={600} aria-label="Last message, branch found" className={field + " w-full resize-y"} value={cfg.done} onChange={(e) => set({ done: e.target.value })} />
          <p className="text-xs text-muted-foreground -mt-1">When their PIN matches a branch with a support number. {"{{branch}}"}, {"{{support_name}}"} and {"{{support_phone}}"} come from Settings → Branches.</p>
          </>}
          <textarea rows={2} maxLength={600} aria-label="Last message, no branch" className={field + " w-full resize-y"} value={cfg.doneNoBranch} onChange={(e) => set({ doneNoBranch: e.target.value })} />
          <p className="text-xs text-muted-foreground -mt-1">{pinAreas ? "Otherwise. " : ""}{"{{name}}"} is their first name, {"{{business}}"} your business name.</p>
          {pinAreas && <label className="flex items-center gap-2 text-sm"><input type="checkbox" role="switch" className="switch" checked={cfg.pinFix} onChange={(e) => set({ pinFix: e.target.checked })} /> Afterwards, a message that is just a new PIN code updates the lead and moves it to that branch</label>}
        </section>

        <section className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" role="switch" className="switch" checked={cfg.invite.on} onChange={(e) => set({ invite: { ...cfg.invite, on: e.target.checked } })} /> Start the questions for website and Meta form leads too</label>
          {cfg.invite.on && (
            <div className="pl-6 space-y-3">
              <p className="text-xs text-muted-foreground">These people haven&apos;t messaged you, so WhatsApp needs an approved template first. When they reply, the questions carry on.</p>
              <div><p className="text-sm mb-1">Welcome template</p><WaTemplateSelect label="Welcome template" name={cfg.invite.template} language={cfg.invite.lang} onChange={(n, l) => set({ invite: { ...cfg.invite, template: n, lang: l } })} /></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div><p className="text-sm mb-1">Its {"{{1}}"}</p><input aria-label="Welcome value 1" className={field + " w-full"} value={cfg.invite.value1} onChange={(e) => set({ invite: { ...cfg.invite, value1: e.target.value } })} placeholder="{{name}}" />
                  <p className="text-xs text-muted-foreground mt-1">{"{{name}}"} for their first name, a field or form field, or {"{{brand}} Service Center"}: the brand comes from the form&apos;s website (lenovo… → Lenovo).</p></div>
                <div><p className="text-sm mb-1">If that field is empty</p><input aria-label="Welcome value fallback" className={field + " w-full"} value={cfg.invite.fallback} onChange={(e) => set({ invite: { ...cfg.invite, fallback: e.target.value } })} placeholder="our Service Center" /></div>
              </div>
              <div><p className="text-sm mb-1">Their reply to the welcome answers</p>
                <SelectField aria-label="Welcome reply answers" className={field} value={cfg.invite.answers} onChange={(e) => set({ invite: { ...cfg.invite, answers: e.target.value } })}>
                  <option value="">Nothing: then ask the first open question</option>
                  {cfg.steps.map((s, i) => <option key={s.id} value={s.id}>Question {i + 1}: {s.ask.slice(0, 50)}</option>)}
                </SelectField></div>
              <div><p className="text-sm mb-1">When their PIN code is missing or wrong</p><WaTemplateSelect label="PIN request template" name={cfg.invite.pinTemplate} language={cfg.invite.lang} onChange={(n, l) => set({ invite: { ...cfg.invite, pinTemplate: n, lang: l } })} hint="Should ask for their 6-digit PIN: their reply is taken as the PIN." /></div>
            </div>
          )}
        </section>

        <section className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" role="switch" className="switch" checked={cfg.nudge.on} onChange={(e) => set({ nudge: { ...cfg.nudge, on: e.target.checked } })} /> Nudge people who stop answering</label>
          {cfg.nudge.on && (
            <div className="pl-6 space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-sm">After
                <input type="number" min={5} max={1440} aria-label="Minutes before a nudge" className={field + " w-20 tabular-nums"} value={cfg.nudge.after} onChange={(e) => set({ nudge: { ...cfg.nudge, after: Number(e.target.value) } })} /> minutes, up to
                <input type="number" min={0} max={5} aria-label="Most nudges" className={field + " w-16 tabular-nums"} value={cfg.nudge.max} onChange={(e) => set({ nudge: { ...cfg.nudge, max: Number(e.target.value) } })} /> times
              </div>
              <textarea rows={2} maxLength={300} aria-label="Nudge message" className={field + " w-full resize-y"} value={cfg.nudge.text} onChange={(e) => set({ nudge: { ...cfg.nudge, text: e.target.value } })} />
              <p className="text-xs text-muted-foreground">The question is repeated under it. Only within 24 hours of their last message, as WhatsApp requires. If they still don&apos;t answer, the lead owner gets a notification to call them.</p>
            </div>
          )}
        </section>

        <div className="save-bar flex items-center gap-3">
          <button onClick={() => void save()} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-3.5 py-2 text-sm font-medium disabled:opacity-60">{busy && <Loader2 className="w-4 h-4 animate-spin" />} Save</button>
          {note && <p role="status" className={`text-sm ${note.ok ? "text-emerald-600" : "text-red-600"}`}>{note.text}</p>}
        </div>
      </>)}
    </div>
  );
}
