"use client";

/** "If nobody answers": carry on as a series in the other marketing app. Shown when both apps are on and this person may use both. */
import type { Handoff } from "@/lib/marketing/handoff";
import { input } from "./shared";

export type { Handoff };
export type HandoffTo = { id: string; name: string; active: boolean }[] | null;

export function HandoffCard({ from, value: h, choices, opensOff, onChange }: { from: "email" | "whatsapp"; value: Handoff | null; choices: HandoffTo; opensOff?: boolean; onChange: (h: Handoff | null) => void }) {
  if (!choices) return null;
  const app = from === "email" ? "WhatsApp" : "Email", to = choices.find((c) => c.id === h?.id);
  return (
    <div className="phone-card space-y-3 p-4 text-sm">
      <label className="block space-y-1.5">
        <span className="font-semibold">If it ends without a reply, carry on with</span>
        <select value={to ? to.id : ""} onChange={(e) => onChange(e.target.value ? { id: e.target.value, days: h?.days ?? 2, who: h?.who ?? "unseen" } : null)} className={input}>
          <option value="">Nothing more</option>
          {choices.map((c) => <option key={c.id} value={c.id}>{app}: {c.name}{c.active ? "" : " (off)"}</option>)}
        </select>
      </label>
      {!choices.length && <p className="text-xs text-muted-foreground">Make automated {from === "email" ? "messages in WhatsApp" : "emails in Email"} first, and you can carry on with them here.</p>}
      {h && to && (
        <>
          <label className="block space-y-1.5">
            <span className="font-medium">For</span>
            <select value={h.who} onChange={(e) => onChange({ ...h, who: e.target.value as Handoff["who"] })} className={input}>
              <option value="unseen">{from === "email" ? "Opened none of them" : "Read none of them"}</option>
              <option value="all">Everyone, no reply</option>
            </select>
          </label>
          <label className="flex items-center gap-2"><input type="number" min={0} max={60} inputMode="numeric" value={h.days} onChange={(e) => onChange({ ...h, days: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })} className="h-9 w-16 rounded-md border bg-card text-center tabular-nums" /> days after the last {from === "email" ? "email" : "message"}</label>
          {opensOff && h.who === "unseen" && <p className="text-xs text-amber-700 dark:text-amber-400">Open tracking is off in Email settings, so everyone counts as not having opened.</p>}
          {!to.active && <p className="text-xs text-amber-700 dark:text-amber-400">“{to.name}” is off, so nobody is passed on. Switch it on too.</p>}
          <p className="text-xs text-muted-foreground">A reply in either app stops both, if “Stop when they reply” is on. People who opted out aren&apos;t passed on.</p>
        </>
      )}
    </div>
  );
}
