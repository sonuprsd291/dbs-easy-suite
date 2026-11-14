import { seesAllLeads } from "@/lib/access";
/**
 * Streaks, points, goals, badges and the daily summaries.
 * Everything is derived from the Activity log (what people did) and the leads themselves (what was won).
 */
import db from "./db";
import { notify } from "./notifications";

export const POINTS = { win: 50, fast: 10, reply: 3, task: 5, stage: 2 } as const;
const DAY = 86400000;

const get = (k: string, d = "") => db.settings.get(k) ?? d;
export const gameTz = () => get("game.tz", "Asia/Kolkata");
export const leaderboardOn = () => get("game.leaderboard", "1") !== "0";
export const winAlertsOn = () => get("game.winAlerts", "1") !== "0";
export const digestsOn = () => get("game.digests", "1") !== "0";

/** yyyy-mm-dd of a moment in the team's timezone. */
export function dayKey(t: number | string | Date, tz = gameTz()): string {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(t)); }
  catch { return new Date(t).toISOString().slice(0, 10); }
}
const shiftDay = (key: string, n: number) => new Date(Date.parse(key + "T12:00:00Z") + n * DAY).toISOString().slice(0, 10);
const hourNow = (tz: string) => { try { return Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }).format(new Date())) % 24; } catch { return new Date().getUTCHours(); } };
/** Monday of the current week (team timezone), as a day key. */
function weekStart(tz: string): string {
  const today = dayKey(Date.now(), tz);
  const dow = (new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7; // Mon=0
  return shiftDay(today, -dow);
}
/** Instant at which a day key starts in `tz` (good to the hour; used only as a cutoff for queries). */
function dayStartIso(key: string, tz: string): string {
  const guess = Date.parse(key + "T00:00:00Z");
  for (const off of [-14, -13, -12, -11, -10, -9, -8, -7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]) {
    const t = guess - off * 3600000 - 1800000; // covers :30 offsets by also trying below
    if (dayKey(t, tz) === key && dayKey(t - 3600000, tz) !== key) return new Date(t).toISOString();
  }
  return new Date(guess - 14 * 3600000).toISOString();
}

function streakOf(days: Set<string>, today: string) {
  let cur = 0;
  let k = days.has(today) ? today : shiftDay(today, -1);
  while (days.has(k)) { cur++; k = shiftDay(k, -1); }
  let best = 0, run = 0, prev = "";
  for (const d of [...days].sort()) { run = prev && shiftDay(prev, 1) === d ? run + 1 : 1; best = Math.max(best, run); prev = d; }
  return { current: cur, best, doneToday: days.has(today) };
}

export const BADGES = [
  { id: "first-win", name: "First win", icon: "🏆", desc: "Close your first deal", of: 1, key: "wins" },
  { id: "closer", name: "Closer", icon: "💰", desc: "Close 10 deals", of: 10, key: "wins" },
  { id: "on-fire", name: "On fire", icon: "🔥", desc: "Keep a 7-day streak", of: 7, key: "bestStreak" },
  { id: "speed", name: "Speed demon", icon: "⚡", desc: "Reply to 5 new leads within 5 minutes", of: 5, key: "fast" },
  { id: "tasker", name: "Task machine", icon: "✅", desc: "Complete 50 tasks", of: 50, key: "tasks" },
] as const;

export function buildGame(user: { id: string; role: string }) {
  const tz = gameTz();
  const today = dayKey(Date.now(), tz);
  const mine = db.activity.forUser(user.id);
  const days = new Set(mine.map((a) => dayKey(a.createdAt, tz)));
  const streak = streakOf(days, today);
  const count = (kind: string, from?: string) => mine.filter((a) => a.kind === kind && (!from || a.createdAt >= from)).length;
  const totals = { wins: count("win"), fast: count("fast"), tasks: count("task"), bestStreak: streak.best };
  const badges = BADGES.map((b) => ({ id: b.id, name: b.name, icon: b.icon, desc: b.desc, of: b.of, have: Math.min(totals[b.key], b.of), earned: totals[b.key] >= b.of }));

  // This week
  const wk = weekStart(tz), wkIso = dayStartIso(wk, tz);
  const weekActs = db.activity.since(wkIso);
  const active = db.user.findAll().filter((u) => u.active);
  const board = active.map((u) => {
    const a = weekActs.filter((x) => x.userId === u.id);
    const n = (k: string) => a.filter((x) => x.kind === k).length;
    const points = n("win") * POINTS.win + n("fast") * POINTS.fast + n("reply") * POINTS.reply + n("task") * POINTS.task + n("stage") * POINTS.stage;
    return { id: u.id, name: u.name, points, wins: n("win"), value: a.filter((x) => x.kind === "win").reduce((s, x) => s + (x.value ?? 0), 0), replies: n("reply"), tasks: n("task"), fast: n("fast") };
  }).sort((a, b) => b.points - a.points || b.wins - a.wins);
  const meRow = board.find((b) => b.id === user.id) ?? { points: 0, wins: 0, value: 0, replies: 0, tasks: 0, fast: 0 };

  // Monthly goal: closed deals this month, from the leads themselves
  const month = today.slice(0, 7);
  const won = db.query<{ value: number; stageChangedAt: string | null; updatedAt: string; assignedTo: string | null }>(
    "SELECT l.value, l.stageChangedAt, l.updatedAt, l.assignedTo FROM Lead l JOIN Stage s ON s.id = l.stageId WHERE s.type = 'won'");
  const inMonth = won.filter((l) => dayKey(l.stageChangedAt || l.updatedAt, tz).startsWith(month) && (seesAllLeads(user) || l.assignedTo === user.id));
  const valueTarget = Number(get("goals.valueTarget")) || 0;
  const dealsTarget = Number(get("goals.dealsTarget")) || 0;
  const monthValue = inMonth.reduce((s, l) => s + (l.value || 0), 0);
  const goal = {
    scope: seesAllLeads(user) ? "team" : "you",
    valueTarget, dealsTarget, value: monthValue, deals: inMonth.length,
    pct: valueTarget ? monthValue / valueTarget : dealsTarget ? inMonth.length / dealsTarget : 0,
    monthLabel: new Intl.DateTimeFormat("en-IN", { timeZone: tz, month: "long" }).format(new Date()),
  };

  return {
    streak: { ...streak, atRisk: !streak.doneToday && streak.current > 0 },
    week: meRow, goal, badges,
    leaderboard: leaderboardOn() ? board.slice(0, 10) : null,
    leaderboardOn: leaderboardOn(),
  };
}

/** Tell the team when a deal closes. */
export async function announceWin(by: { id: string; name: string }, lead: { id: string; name: string; value: number | null }) {
  if (!winAlertsOn()) return;
  await notify("all", {
    kind: "lead", title: `🎉 ${by.name} won a deal`,
    body: `${lead.name}${lead.value ? ` · ₹${Number(lead.value).toLocaleString("en-IN")}` : ""}`, url: `/crm/leads/${lead.id}`,
  }, by.id);
}

/** Morning and evening summaries. Called every minute; each person gets each one at most once a day. */
export async function sendDigests() {
  if (!digestsOn()) return;
  const tz = gameTz();
  const h = hourNow(tz);
  const kind = h === 9 ? "am" : h === 19 ? "pm" : null;
  if (!kind) return;
  const today = dayKey(Date.now(), tz);
  const now = new Date().toISOString();
  const users = db.user.findAll().filter((u) => u.active);
  const tasks = db.task.list({ status: "open" });
  const leads = db.stage.findManyWithLeads();
  const closed = new Set(leads.filter((s) => s.type === "won" || s.type === "lost").map((s) => s.id));
  for (const u of users) {
    const mark = `game.digest.${u.id}.${kind}`;
    if (db.settings.get(mark) === today) continue;
    db.settings.set(mark, today);
    const g = buildGame(u);
    if (kind === "am") {
      const myLeads = leads.flatMap((s) => s.leads).filter((l) => !closed.has(l.stageId) && (seesAllLeads(u) || l.assignedTo === u.id));
      const followUps = myLeads.filter((l) => (l as { nextFollowUpAt?: string | null }).nextFollowUpAt && Date.parse((l as { nextFollowUpAt: string }).nextFollowUpAt) <= Date.parse(now) + 12 * 3600000).length;
      const dueTasks = tasks.filter((t) => t.assigneeId === u.id && t.dueAt && dayKey(t.dueAt, tz) <= today).length;
      const fresh = myLeads.filter((l) => !(l as { firstResponseAt?: string | null }).firstResponseAt && Date.now() - Date.parse(l.createdAt) < 2 * DAY).length;
      const bits = [followUps && `${followUps} follow-up${followUps > 1 ? "s" : ""}`, dueTasks && `${dueTasks} task${dueTasks > 1 ? "s" : ""}`, fresh && `${fresh} new lead${fresh > 1 ? "s" : ""} to contact`].filter(Boolean);
      if (!bits.length && !g.streak.current) continue;
      await notify([u.id], { kind: "task", title: "Good morning ☀️", body: `${bits.join(" · ") || "Nothing urgent today"}${g.streak.current ? ` · 🔥 ${g.streak.current}-day streak` : ""}`, url: "/crm/today" });
    } else {
      const dayActs = db.activity.since(dayStartIso(today, tz)).filter((a) => a.userId === u.id);
      const t = dayActs.filter((a) => a.kind === "task").length, r = dayActs.filter((a) => a.kind === "reply").length, w = dayActs.filter((a) => a.kind === "win").length;
      if (dayActs.length) {
        const bits = [w && `${w} deal${w > 1 ? "s" : ""} won`, t && `${t} task${t > 1 ? "s" : ""} done`, r && `${r} repl${r > 1 ? "ies" : "y"} sent`].filter(Boolean);
        await notify([u.id], { kind: "task", title: "Nice work today 🌙", body: `${bits.join(" · ")}${g.streak.current ? ` · 🔥 ${g.streak.current}-day streak` : ""}`, url: "/crm/today" });
      } else if (g.streak.current >= 2) {
        await notify([u.id], { kind: "task", title: `Keep your ${g.streak.current}-day streak 🔥`, body: "One reply or task before midnight keeps it alive.", url: "/crm/today" });
      }
    }
  }
}
