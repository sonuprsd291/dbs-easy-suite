"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { celebrate } from "@/lib/celebrate";

type Row = { id: string; name: string; points: number; wins: number; value: number; replies: number; tasks: number; fast: number };
type Game = {
  me: string;
  streak: { current: number; best: number; doneToday: boolean; atRisk: boolean };
  week: Omit<Row, "id" | "name">;
  goal: { scope: string; valueTarget: number; dealsTarget: number; value: number; deals: number; pct: number; monthLabel: string };
  badges: { id: string; name: string; icon: string; desc: string; of: number; have: number; earned: boolean }[];
  leaderboard: Row[] | null;
  leaderboardOn: boolean;
};

const inr = (n: number) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)}L` : `₹${Math.round(n).toLocaleString("en-IN")}`);
const seen = (k: string) => { try { return localStorage.getItem(k) === "1"; } catch { return true; } };
const mark = (k: string) => { try { localStorage.setItem(k, "1"); } catch { /* optional */ } };

function Ring({ pct, children }: { pct: number; children: React.ReactNode }) {
  const r = 30, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct));
  return (
    <div className="relative w-[76px] h-[76px] shrink-0">
      <svg viewBox="0 0 76 76" className="w-full h-full -rotate-90" aria-hidden>
        <circle cx="38" cy="38" r={r} fill="none" strokeWidth="7" className="stroke-muted" />
        <circle cx="38" cy="38" r={r} fill="none" strokeWidth="7" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - p)}
          className={`transition-[stroke-dashoffset] duration-700 ${pct >= 1 ? "stroke-emerald-500" : "stroke-indigo-500"}`} />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums">{children}</div>
    </div>
  );
}

export function GamePanel({ isAdmin }: { isAdmin: boolean }) {
  const [g, setG] = useState<Game | null>(null);

  useEffect(() => {
    fetch("/api/game", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d: Game | null) => {
      if (!d) return;
      setG(d);
      // one-time moments
      const month = new Date().toISOString().slice(0, 7);
      if (d.goal.pct >= 1 && !seen(`goal100-${month}`)) { mark(`goal100-${month}`); celebrate(`🏁 Monthly goal reached!`); }
      else if (d.goal.pct >= 0.5 && !seen(`goal50-${month}`)) { mark(`goal50-${month}`); celebrate(`Halfway to the ${d.goal.monthLabel} goal 🎯`, false); }
      for (const m of [3, 7, 14, 30, 60, 100]) {
        if (d.streak.current >= m && !seen(`streak${m}-${d.streak.current >= m ? Math.floor(Date.now() / 864e5) - d.streak.current : 0}`)) {
          mark(`streak${m}-${Math.floor(Date.now() / 864e5) - d.streak.current}`);
          if (d.streak.current === m) celebrate(`🔥 ${m}-day streak!`);
        }
      }
    }).catch(() => {});
  }, []);

  if (!g) return <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-[108px] rounded-xl" />)}</div>;

  const goalSet = g.goal.valueTarget > 0 || g.goal.dealsTarget > 0;
  const rank = g.leaderboard ? g.leaderboard.findIndex((r) => r.id === g.me) + 1 : 0;
  const tile = "rounded-xl border bg-card p-4 flex items-center gap-4 min-w-0";

  return (
    <section className="space-y-3" aria-label="Streak, goal and points">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className={tile}>
          <div className={`w-[76px] h-[76px] shrink-0 rounded-full flex items-center justify-center text-4xl ${g.streak.current ? "bg-orange-100 dark:bg-orange-950" : "bg-muted grayscale"}`}>🔥</div>
          <div className="min-w-0">
            <div className="text-2xl font-bold tabular-nums leading-none">{g.streak.current}<span className="text-sm font-medium text-muted-foreground"> day{g.streak.current === 1 ? "" : "s"}</span></div>
            <p className="text-xs text-muted-foreground mt-1.5">
              {g.streak.doneToday ? "Done for today ✓" : g.streak.atRisk ? "Reply, finish a task or move a deal to keep it" : "Do one thing today to start a streak"}
            </p>
            {g.streak.best > g.streak.current && <p className="text-[11px] text-muted-foreground">Best {g.streak.best}</p>}
          </div>
        </div>

        <div className={tile}>
          <Ring pct={g.goal.pct}>{goalSet ? `${Math.round(g.goal.pct * 100)}%` : "–"}</Ring>
          <div className="min-w-0">
            <div className="text-xs uppercase tracking-wide text-muted-foreground">{g.goal.monthLabel} goal{g.goal.scope === "you" ? " · yours" : " · team"}</div>
            {goalSet ? (
              <>
                <div className="text-lg font-bold tabular-nums leading-tight">{inr(g.goal.value)}{g.goal.valueTarget ? <span className="text-sm font-medium text-muted-foreground"> / {inr(g.goal.valueTarget)}</span> : null}</div>
                <p className="text-xs text-muted-foreground">{g.goal.deals} deal{g.goal.deals === 1 ? "" : "s"} won{g.goal.dealsTarget ? ` of ${g.goal.dealsTarget}` : ""}</p>
              </>
            ) : isAdmin ? (
              <Link href="/settings#goals" className="text-sm text-indigo-600 dark:text-indigo-400 underline">Set a monthly target</Link>
            ) : <p className="text-sm text-muted-foreground">No target set yet</p>}
          </div>
        </div>

        <div className={tile}>
          <div className="w-[76px] h-[76px] shrink-0 rounded-full bg-indigo-100 dark:bg-indigo-950 flex flex-col items-center justify-center">
            <span className="text-2xl font-bold tabular-nums leading-none">{g.week.points}</span>
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground mt-0.5">points</span>
          </div>
          <div className="min-w-0 text-xs text-muted-foreground space-y-0.5">
            <div className="text-xs uppercase tracking-wide">This week</div>
            <div><b className="text-foreground">{g.week.wins}</b> won · <b className="text-foreground">{g.week.replies}</b> replies</div>
            <div><b className="text-foreground">{g.week.tasks}</b> tasks · <b className="text-foreground">{g.week.fast}</b> ⚡ fast</div>
            {rank > 0 && <div className="text-foreground font-medium">#{rank} on the team</div>}
          </div>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {g.leaderboard && (
          <div className="rounded-xl border bg-card min-w-0 self-start">
            <h2 className="px-4 py-3 border-b text-sm font-semibold">Leaderboard · this week</h2>
            {g.leaderboard.length === 0 ? <p className="px-4 py-5 text-sm text-muted-foreground">Nobody on the board yet. Be first.</p> : (
              <ol className="divide-y">
                {g.leaderboard.map((r, i) => (
                  <li key={r.id} className={`flex items-center gap-3 px-4 py-2.5 text-sm ${r.id === g.me ? "bg-indigo-50/60 dark:bg-indigo-950/30" : ""}`}>
                    <span className="w-6 text-center">{["🥇", "🥈", "🥉"][i] ?? <span className="text-xs text-muted-foreground">{i + 1}</span>}</span>
                    <span className="truncate font-medium">{r.name}{r.id === g.me ? " (you)" : ""}</span>
                    <span className="ml-auto text-xs text-muted-foreground shrink-0">{r.wins > 0 ? `${r.wins} won · ` : ""}{r.replies} replies</span>
                    <span className="w-12 text-right font-semibold tabular-nums">{r.points}</span>
                  </li>
                ))}
              </ol>
            )}
            <p className="px-4 py-2 border-t text-[11px] text-muted-foreground">Won deal 50 · fast reply (under 5 min) 10 · task 5 · reply 3 · stage move 2</p>
          </div>
        )}
        <div className={`rounded-xl border bg-card min-w-0 ${g.leaderboard ? "" : "md:col-span-2"}`}>
          <h2 className="px-4 py-3 border-b text-sm font-semibold">Badges · {g.badges.filter((b) => b.earned).length}/{g.badges.length}</h2>
          <ul className="grid gap-px bg-border sm:grid-cols-1">
            {g.badges.map((b) => (
              <li key={b.id} className="flex items-center gap-3 px-4 py-2.5 bg-card text-sm">
                <span className={`text-xl ${b.earned ? "" : "grayscale opacity-40"}`}>{b.icon}</span>
                <div className="min-w-0 flex-1">
                  <div className={`font-medium ${b.earned ? "" : "text-muted-foreground"}`}>{b.name}</div>
                  <div className="text-xs text-muted-foreground truncate">{b.desc}</div>
                </div>
                {b.earned ? <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">Earned</span>
                  : <span className="text-xs text-muted-foreground tabular-nums">{b.have}/{b.of}</span>}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
