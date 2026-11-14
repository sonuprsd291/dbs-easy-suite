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

export function GamePanel({ isAdmin }: { isAdmin: boolean }) {
  const [g, setG] = useState<Game | null>(null);

  useEffect(() => {
    fetch("/api/game", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d: Game | null) => {
      if (!d) return;
      setG(d);
      // one-time moments
      const month = new Date().toISOString().slice(0, 7);
      if (d.goal.pct >= 1 && !seen(`goal100-${month}`)) { mark(`goal100-${month}`); celebrate(`🏁 Monthly goal reached!`); }
      for (const m of [3, 7, 14, 30, 60, 100]) {
        if (d.streak.current >= m && !seen(`streak${m}-${d.streak.current >= m ? Math.floor(Date.now() / 864e5) - d.streak.current : 0}`)) {
          mark(`streak${m}-${Math.floor(Date.now() / 864e5) - d.streak.current}`);
          if (d.streak.current === m) celebrate(`🔥 ${m}-day streak!`);
        }
      }
    }).catch(() => {});
  }, []);

  const [open, setOpen] = useState(false);
  if (!g) return <div className="skeleton h-11 rounded-xl" />;

  const goalSet = g.goal.valueTarget > 0 || g.goal.dealsTarget > 0;
  const rank = g.leaderboard ? g.leaderboard.findIndex((r) => r.id === g.me) + 1 : 0;

  return (
    <section className="space-y-3" aria-label="Streak, goal and points">
      <div className="rounded-xl border bg-card px-4 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <span title={g.streak.doneToday ? "Done for today" : "Reply, finish a task or move a deal to keep it"} className={g.streak.current ? "" : "text-muted-foreground"}>
          🔥 <b className="tabular-nums">{g.streak.current}</b> day{g.streak.current === 1 ? "" : "s"}
          {g.streak.atRisk && <span className="text-xs text-amber-600 dark:text-amber-400"> · keep it going</span>}
        </span>
        {goalSet ? (
          <span className="flex items-center gap-2 min-w-0">
            <span className="w-20 h-1.5 rounded-full bg-muted overflow-hidden"><span className={`block h-full ${g.goal.pct >= 1 ? "bg-emerald-500" : "bg-indigo-500"}`} style={{ width: `${Math.min(100, g.goal.pct * 100)}%` }} /></span>
            <span className="text-muted-foreground text-xs">{Math.round(g.goal.pct * 100)}% of {g.goal.valueTarget ? inr(g.goal.valueTarget) : `${g.goal.dealsTarget} deals`}</span>
          </span>
        ) : isAdmin ? <Link href="/crm/settings#goals" className="text-xs text-muted-foreground underline">Set a monthly goal</Link> : null}
        <span className="text-muted-foreground text-xs"><b className="text-foreground tabular-nums">{g.week.points}</b> pts this week{rank > 0 ? ` · #${rank}` : ""}</span>
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="ml-auto text-xs text-muted-foreground hover:text-foreground">{open ? "Hide" : "Details"}</button>
      </div>

      {open && <div className="grid gap-3 md:grid-cols-2">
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
      </div>}
    </section>
  );
}
