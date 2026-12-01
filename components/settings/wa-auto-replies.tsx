"use client";

import { useEffect, useState } from "react";
import { Bot, Loader2, Plus, Trash2 } from "lucide-react";
import { DEFAULT_WELCOME, matchRule, type KeywordRule } from "@/lib/wa-auto-rules";
import { SelectField } from "@/components/ui/select-field";

const field = "rounded-lg border bg-background px-2.5 py-1.5 text-sm";
const newRule = (): KeywordRule => ({ id: Math.random().toString(36).slice(2, 10), keywords: "", match: "contains", reply: "", on: true });

/** Settings → WhatsApp: welcome message, keyword auto-replies and STOP handling. */
export function WhatsAppAutoRepliesCard() {
  const [welcomeOn, setWelcomeOn] = useState(false);
  const [welcome, setWelcome] = useState(DEFAULT_WELCOME);
  const [rules, setRules] = useState<KeywordRule[]>([]);
  const [optOut, setOptOut] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [test, setTest] = useState("");

  useEffect(() => {
    fetch("/api/settings", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((s: Record<string, string> | null) => {
      if (s) {
        setWelcomeOn(s["wa.welcome.enabled"] === "1");
        if (s["wa.welcome.text"]) setWelcome(s["wa.welcome.text"]);
        try { setRules(JSON.parse(s["wa.keywords"] || "[]")); } catch { /* none */ }
        setOptOut(s["wa.optout.enabled"] !== "0");
      }
      setLoaded(true);
    }).catch(() => setLoaded(true));
  }, []);

  const setRule = (id: string, patch: Partial<KeywordRule>) => setRules((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  // A main on/off switch saves straight away; the rest of the card waits for Save
  async function saveNow(patch: Record<string, string>, undo: () => void, okText: string) {
    setNote(null);
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) }).catch(() => null);
    if (r?.ok) setNote({ ok: true, text: okText }); else { undo(); setNote({ ok: false, text: "Could not save. Try again." }); }
  }
  async function save() {
    const bad = rules.find((r) => r.on && (!r.keywords.trim() || !r.reply.trim()));
    if (bad) { setNote({ ok: false, text: "Each keyword reply needs keywords and a reply. Remove or switch off the empty one." }); return; }
    setBusy(true); setNote(null);
    const clean = rules.filter((r) => r.keywords.trim() || r.reply.trim()).map((r) => ({ ...r, keywords: r.keywords.trim().slice(0, 300), reply: r.reply.trim().slice(0, 1000) })).slice(0, 50);
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ "wa.welcome.enabled": welcomeOn ? "1" : "0", "wa.welcome.text": welcome, "wa.keywords": JSON.stringify(clean), "wa.optout.enabled": optOut ? "1" : "0" }) }).catch(() => null);
    setBusy(false);
    if (r?.ok) setRules(clean);
    setNote(r?.ok ? { ok: true, text: "Saved. New messages get these replies straight away." } : { ok: false, text: "Could not save. Try again." });
  }

  const hit = test.trim() ? matchRule(test, rules) : null;

  return (
    <div className="rounded-xl border bg-card p-5 space-y-5">
      <div className="flex items-start gap-3">
        <Bot className="w-5 h-5 text-violet-500 mt-0.5 shrink-0" />
        <div>
          <h2 className="text-base font-semibold">Auto-replies</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Instant answers while your team is busy. Each customer message gets at most one: a keyword reply first, then the welcome, then the out-of-office reply. Auto-replies show in the chat in purple.</p>
        </div>
      </div>

      {!loaded ? <div className="skeleton h-32 rounded" /> : (<>
        <section className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" role="switch" className="switch" checked={welcomeOn} onChange={(e) => { const v = e.target.checked; setWelcomeOn(v); void saveNow({ "wa.welcome.enabled": v ? "1" : "0" }, () => setWelcomeOn(!v), v ? "Welcome message on." : "Welcome message off."); }} /> Welcome message</label>
          <p className="text-xs text-muted-foreground -mt-1">Sent once, the first time someone ever messages you.</p>
          {welcomeOn && (
            <div className="pl-6 space-y-1">
              <textarea rows={2} maxLength={1000} aria-label="Welcome message" className={field + " w-full resize-y"} value={welcome} onChange={(e) => setWelcome(e.target.value)} />
              <p className="text-xs text-muted-foreground">{"{{name}}"} is their first name, {"{{business}}"} your business name.</p>
            </div>
          )}
        </section>

        <section className="space-y-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-medium mr-auto">Keyword replies</h3>
            <button onClick={() => setRules((r) => [...r, newRule()])} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium hover:bg-muted"><Plus className="w-3.5 h-3.5" /> Add reply</button>
          </div>
          <p className="text-xs text-muted-foreground">When a message mentions a keyword, this reply goes out (once an hour per chat at most). Separate keywords with commas, for example <i>price, rate, cost</i>.</p>
          {rules.length === 0 && <p className="text-sm text-muted-foreground rounded-lg border border-dashed px-3 py-4 text-center">No keyword replies yet. Add one for your most common question, like prices, address or timings.</p>}
          <ul className="space-y-2">
            {rules.map((r) => (
              <li key={r.id} className={`rounded-lg border p-3 space-y-2 ${r.on ? "" : "opacity-60"}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <input className={field + " flex-1 min-w-40"} placeholder="Keywords: price, rate, cost" aria-label="Keywords" value={r.keywords} onChange={(e) => setRule(r.id, { keywords: e.target.value })} />
                  <SelectField className={field} aria-label="How to match" value={r.match} onChange={(e) => setRule(r.id, { match: e.target.value as KeywordRule["match"] })}>
                    <option value="contains">Message contains it</option>
                    <option value="exact">Message is exactly it</option>
                  </SelectField>
                  <label className="inline-flex items-center gap-1.5 text-xs"><input type="checkbox" role="switch" className="switch" checked={r.on} onChange={(e) => setRule(r.id, { on: e.target.checked })} /> On</label>
                  <button onClick={() => setRules((rs) => rs.filter((x) => x.id !== r.id))} aria-label="Remove this reply" className="p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
                </div>
                <textarea rows={2} maxLength={1000} className={field + " w-full resize-y"} placeholder="Reply, e.g. Hi {{name}}, our packages start at ₹4,999. Here's the full list: …" aria-label="Reply" value={r.reply} onChange={(e) => setRule(r.id, { reply: e.target.value })} />
              </li>
            ))}
          </ul>
          {rules.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <input className={field + " flex-1 min-w-48"} placeholder="Try a message, e.g. what is the price?" aria-label="Test a message" value={test} onChange={(e) => setTest(e.target.value)} />
              {test.trim() && <span className={`text-xs ${hit ? "text-green-700 dark:text-green-400" : "text-muted-foreground"}`}>{hit ? `Answers with: "${hit.reply.slice(0, 60)}${hit.reply.length > 60 ? "…" : ""}"` : "No keyword reply matches"}</span>}
            </div>
          )}
        </section>

        <section>
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" role="switch" className="switch" checked={optOut} onChange={(e) => { const v = e.target.checked; setOptOut(v); void saveNow({ "wa.optout.enabled": v ? "1" : "0" }, () => setOptOut(!v), v ? "STOP handling on." : "STOP handling off."); }} /> Handle STOP</label>
          <p className="text-xs text-muted-foreground">Anyone who replies STOP is left out of broadcasts and told so; START brings them back. Recommended: it keeps your number in good standing with WhatsApp.</p>
        </section>

        <div className="save-bar flex items-center gap-3">
          <button onClick={save} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 text-white px-3 py-2 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">{busy && <Loader2 className="w-4 h-4 animate-spin" />} Save auto-replies</button>
          {note && <p role="status" className={`text-sm ${note.ok ? "text-green-700 dark:text-green-400" : "text-red-600"}`}>{note.text}</p>}
        </div>
      </>)}
    </div>
  );
}
