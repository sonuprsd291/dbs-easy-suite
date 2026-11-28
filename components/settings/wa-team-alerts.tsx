"use client";

import { useEffect, useState } from "react";
import { BellRing, Loader2 } from "lucide-react";
import { WaTemplateSelect } from "./wa-template-select";

type S = { assign: string; assignLang: string; waitingOn: boolean; waiting: string; waitingLang: string; waitingMin: number };

/** Settings → WhatsApp: alerts to your own team on their phones (needs each person's phone in Team). */
export function WhatsAppTeamAlertsCard() {
  const [s, setS] = useState<S | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    fetch("/api/settings", { cache: "no-store" }).then((r) => (r.ok ? r.json() : {})).then((v: Record<string, string>) => setS({
      assign: v["wa.alert.assign"] || "", assignLang: v["wa.alert.assign.lang"] || "en",
      waitingOn: v["wa.alert.waiting.on"] === "1", waiting: v["wa.alert.waiting"] || "", waitingLang: v["wa.alert.waiting.lang"] || "en",
      waitingMin: Number(v["wa.alert.waiting.min"]) || 5,
    })).catch(() => setS(null));
  }, []);
  const set = (p: Partial<S>) => setS((c) => (c ? { ...c, ...p } : c));

  async function save() {
    if (!s) return;
    setBusy(true); setNote(null);
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      "wa.alert.assign": s.assign, "wa.alert.assign.lang": s.assignLang,
      "wa.alert.waiting.on": s.waitingOn ? "1" : "0", "wa.alert.waiting": s.waiting, "wa.alert.waiting.lang": s.waitingLang,
      "wa.alert.waiting.min": String(Math.min(120, Math.max(2, s.waitingMin || 5))),
    }) }).catch(() => null);
    setBusy(false);
    setNote(r?.ok ? { ok: true, text: "Saved." } : { ok: false, text: "Could not save. Try again." });
  }

  return (
    <div className="rounded-xl border bg-card p-5 space-y-5">
      <div className="flex items-start gap-3">
        <BellRing className="w-5 h-5 text-amber-500 mt-0.5 shrink-0" />
        <div>
          <h2 className="text-base font-semibold">Team alerts on WhatsApp</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Ping your team on their own WhatsApp, using the phone number in Team. Each alert uses an approved template with the lead&apos;s name as {"{{1}}"}. Alerts don&apos;t show up as chats in your inbox.</p>
        </div>
      </div>
      {!s ? <div className="skeleton h-32 rounded" /> : (<>
        <section className="space-y-1.5">
          <h3 className="text-sm font-medium">When a lead is given to someone</h3>
          <WaTemplateSelect label="Lead assigned template" name={s.assign} language={s.assignLang} onChange={(n, l) => set({ assign: n, assignLang: l })} hint="Goes once per lead to its new owner. None = no WhatsApp alert (the app notification still goes)." />
        </section>
        <section className="space-y-2">
          <label className="flex flex-wrap items-center gap-2 text-sm font-medium"><input type="checkbox" className="accent-indigo-600 w-4 h-4" checked={s.waitingOn} onChange={(e) => set({ waitingOn: e.target.checked })} />
            When a customer&apos;s WhatsApp has no reply for
            <input type="number" min={2} max={120} aria-label="Minutes without a reply" className="rounded-lg border bg-background px-2 py-1 text-sm w-16 tabular-nums" value={s.waitingMin} onChange={(e) => set({ waitingMin: Number(e.target.value) })} /> minutes
          </label>
          {s.waitingOn && <div className="pl-6"><WaTemplateSelect label="Customer waiting template" name={s.waiting} language={s.waitingLang} onChange={(n, l) => set({ waiting: n, waitingLang: l })} hint="The lead's owner (or the branch team, or the admins) get an app notification, and this template if you pick one: {{1}} the lead's name, {{2}} the minutes. Once per unanswered message." /></div>}
        </section>
        <div className="flex items-center gap-3">
          <button onClick={save} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-3.5 py-2 text-sm font-medium disabled:opacity-60">{busy && <Loader2 className="w-4 h-4 animate-spin" />} Save</button>
          {note && <p role="status" className={`text-sm ${note.ok ? "text-emerald-600" : "text-red-600"}`}>{note.text}</p>}
        </div>
      </>)}
    </div>
  );
}
