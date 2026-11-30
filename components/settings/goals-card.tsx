"use client";

import { useEffect, useState } from "react";
import { SelectField } from "@/components/ui/select-field";

const KEYS = ["goals.valueTarget", "goals.dealsTarget", "game.leaderboard", "game.winAlerts", "game.digests", "game.tz"] as const;
const ZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York", "America/Los_Angeles", "Australia/Sydney", "UTC"];

/** Monthly target plus switches for the streak, leaderboard, win alerts and daily summaries. */
export function GoalsCard() {
  const [v, setV] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => { fetch("/api/settings").then((r) => r.json()).then((d) => { setV(d); setLoaded(true); }).catch(() => setLoaded(true)); }, []);
  const on = (k: string) => (v[k] ?? "1") !== "0";
  const flip = (k: string) => setV({ ...v, [k]: on(k) ? "0" : "1" });

  async function save() {
    setMsg("");
    const body: Record<string, string> = {};
    for (const k of KEYS) body[k] = v[k] ?? (k.startsWith("game.") && k !== "game.tz" ? "1" : "");
    // an empty number clears the target
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setMsg(r.ok ? "✓ Saved" : "Couldn't save");
    setTimeout(() => setMsg(""), 2500);
  }
  if (!loaded) return null;

  const toggle = (k: string, title: string, hint: string) => (
    <label className="flex items-start gap-3 py-2 cursor-pointer">
      <input type="checkbox" role="switch" className="switch mt-0.5" checked={on(k)} onChange={() => flip(k)} />
      <span><span className="text-sm font-medium block">{title}</span><span className="text-xs text-muted-foreground">{hint}</span></span>
    </label>
  );
  const inp = "w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";

  return (
    <div className="rounded-xl border bg-card p-6 space-y-5">
      <div>
        <h2 className="text-base font-semibold">Goals &amp; rewards</h2>
        <p className="text-sm text-muted-foreground mt-0.5">A monthly target, streaks, points and a little celebration. Everything shows on the Today page.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1.5"><span className="text-sm font-medium">Monthly target (closed value, ₹)</span>
          <input inputMode="numeric" value={v["goals.valueTarget"] ?? ""} onChange={(e) => setV({ ...v, "goals.valueTarget": e.target.value.replace(/[^\d]/g, "") })} placeholder="e.g. 500000" className={inp} />
          <span className="text-xs text-muted-foreground block">Admins see the whole team against it. Each person sees their own deals.</span>
        </label>
        <label className="space-y-1.5"><span className="text-sm font-medium">Monthly deals target (optional)</span>
          <input inputMode="numeric" value={v["goals.dealsTarget"] ?? ""} onChange={(e) => setV({ ...v, "goals.dealsTarget": e.target.value.replace(/[^\d]/g, "") })} placeholder="e.g. 10" className={inp} />
        </label>
      </div>

      <div className="divide-y rounded-lg border px-4">
        {toggle("game.leaderboard", "Team leaderboard", "A weekly points table everyone on the team can see. Turn it off if you'd rather keep scores private.")}
        {toggle("game.winAlerts", "Announce won deals", "Everyone gets a notification when a deal is won.")}
        {toggle("game.digests", "Morning and evening summaries", "A short push at 9 am (what's due) and 7 pm (what you got done, or a nudge to protect a streak).")}
      </div>

      <label className="space-y-1.5 block max-w-xs"><span className="text-sm font-medium">Team time zone</span>
        <SelectField value={v["game.tz"] ?? "Asia/Kolkata"} onChange={(e) => setV({ ...v, "game.tz": e.target.value })} className={inp}>
          {ZONES.map((z) => <option key={z} value={z}>{z.replace("_", " ")}</option>)}
        </SelectField>
        <span className="text-xs text-muted-foreground block">Decides when a day ends for streaks and when summaries go out.</span>
      </label>

      <div className="save-bar flex items-center gap-3">
        <button onClick={save} className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium">Save</button>
        {msg && <span className="text-sm text-green-600 dark:text-green-400">{msg}</span>}
      </div>
    </div>
  );
}
