/**
 * DBS Easy Calendar: dates, repeats and free slots. Pure functions (no database), used by the server, the
 * screens and the tests.
 *
 * Times: a timed event stores UTC ISO instants; an all-day event stores dates (yyyy-mm-dd, end inclusive).
 * The business runs on India time (IST, UTC+5:30, no daylight saving), so "which day" and working hours are IST.
 */

export const TZ_MIN = 330;
const TZ_MS = TZ_MIN * 60_000;
const DAY_MS = 864e5;

export type Repeat = "none" | "daily" | "weekdays" | "weekly" | "monthly" | "yearly";
export const REPEATS: Repeat[] = ["none", "daily", "weekdays", "weekly", "monthly", "yearly"];

export const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + "T00:00:00Z"));
export const isInstant = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}T/.test(s) && !isNaN(Date.parse(s));
export const isHm = (s: unknown): s is string => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

/** yyyy-mm-dd plus n days */
export const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * DAY_MS).toISOString().slice(0, 10);
/** Day of the week, 0 = Sunday */
export const weekday = (d: string) => new Date(d + "T00:00:00Z").getUTCDay();
/** Whole days from a to b */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY_MS);
/** The IST date of an instant */
export const istDate = (ms: number | string) => new Date((typeof ms === "string" ? Date.parse(ms) : ms) + TZ_MS).toISOString().slice(0, 10);
/** IST minutes since midnight of an instant */
export const istMinutes = (ms: number | string) => { const d = new Date((typeof ms === "string" ? Date.parse(ms) : ms) + TZ_MS); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
/** The instant of an IST date and wall time ("09:30" or minutes) */
export const istInstant = (date: string, time: string | number) => {
  const mins = typeof time === "number" ? time : Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  return Date.parse(date + "T00:00:00Z") - TZ_MS + mins * 60_000;
};
export const todayIst = (now = Date.now()) => istDate(now);
export const hmToMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

/** The same day of month `n` months on, or null when that month is too short (the 31st, 29 Feb) */
function addMonths(d: string, n: number): string | null {
  const [y, m, day] = d.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  if (day > last) return null;
  t.setUTCDate(day);
  return t.toISOString().slice(0, 10);
}

export type Timing = {
  startAt: string; endAt: string; allDay: boolean;
  repeat: Repeat; repeatUntil: string | null; exdates: string[];
};
export type Occurrence = { key: string; start: string; end: string; startDay: string; endDay: string };

/** The first and last IST day an event (one occurrence) covers */
export function span(t: Pick<Timing, "startAt" | "endAt" | "allDay">): { startDay: string; endDay: string } {
  if (t.allDay) return { startDay: t.startAt, endDay: t.endAt < t.startAt ? t.startAt : t.endAt };
  const s = Date.parse(t.startAt), e = Math.max(s, Date.parse(t.endAt));
  // An event ending exactly at midnight doesn't spill into the next day
  return { startDay: istDate(s), endDay: istDate(e > s ? e - 1 : e) };
}

/**
 * Each time an event happens that touches the IST days from..to (inclusive). A repeat runs on from the first
 * occurrence until `repeatUntil`; a day in `exdates` (an occurrence key) is skipped. Capped at `max`.
 */
export function occurrences(t: Timing, from: string, to: string, max = 1000): Occurrence[] {
  const first = span(t);
  const lenDays = daysBetween(first.startDay, first.endDay);
  const timeOfDay = t.allDay ? 0 : Date.parse(t.startAt) - istInstant(first.startDay, 0);
  const dur = t.allDay ? 0 : Math.max(0, Date.parse(t.endAt) - Date.parse(t.startAt));
  const ex = new Set(t.exdates);
  const out: Occurrence[] = [];
  const emit = (day: string) => {
    const endDay = addDays(day, lenDays);
    if (endDay < from || day > to) return;
    const start = t.allDay ? day : new Date(istInstant(day, 0) + timeOfDay).toISOString();
    const end = t.allDay ? endDay : new Date(Date.parse(start) + dur).toISOString();
    const key = start;
    if (!ex.has(key)) out.push({ key, start, end, startDay: day, endDay });
  };
  if (t.repeat === "none") { emit(first.startDay); return out; }
  const until = t.repeatUntil && t.repeatUntil < to ? t.repeatUntil : to;
  const d0 = first.startDay;
  if (t.repeat === "daily" || t.repeat === "weekly" || t.repeat === "weekdays") {
    const step = t.repeat === "weekly" ? 7 : 1;
    // Jump straight to the first occurrence that could reach `from`
    const skip = Math.max(0, Math.floor((daysBetween(d0, from) - lenDays) / step));
    for (let k = skip; out.length < max; k++) {
      const day = addDays(d0, k * step);
      if (day > until) break;
      if (t.repeat === "weekdays" && (weekday(day) === 0 || weekday(day) === 6)) continue;
      emit(day);
    }
    return out;
  }
  const months = t.repeat === "yearly" ? 12 : 1;
  const skip = Math.max(0, Math.floor((daysBetween(d0, from) - lenDays) / (months * 31)) - 1);
  for (let k = skip; out.length < max && k < skip + 1200; k++) {
    const day = addMonths(d0, k * months);
    if (!day) continue;
    if (day > until) break;
    emit(day);
  }
  return out;
}

// ── working hours and free slots ────────────────────────────────────────────

export type Window = { start: string; end: string };
/** Working hours by day of the week (0 = Sunday); an empty list = not working that day */
export type Hours = { days: Window[][] };
export const DEFAULT_HOURS: Hours = { days: [[], ...Array.from({ length: 6 }, () => [{ start: "09:30", end: "18:30" }])] };

export function cleanHours(v: unknown): Hours | null {
  const days = (v as { days?: unknown })?.days;
  if (!Array.isArray(days) || days.length !== 7) return null;
  const out: Window[][] = [];
  for (const d of days) {
    if (!Array.isArray(d)) return null;
    const ws = d.slice(0, 4).filter((w): w is Window => isHm(w?.start) && isHm(w?.end) && hmToMin(w.end) > hmToMin(w.start)).map((w) => ({ start: w.start, end: w.end }));
    ws.sort((a, b) => a.start.localeCompare(b.start));
    out.push(ws);
  }
  return { days: out };
}

/** A busy stretch, in ms since the epoch */
export type Busy = { start: number; end: number };

export type SlotRules = { duration: number; step: number; buffer: number; minNoticeMins: number; maxDays: number };

/**
 * Start times (ms) on an IST day when this person is free for a meeting: inside their working hours, after the
 * minimum notice, within the booking window, and clear of every busy stretch (with the buffer either side).
 */
export function freeSlots(day: string, hours: Hours, busy: Busy[], r: SlotRules, now = Date.now()): number[] {
  const today = todayIst(now);
  if (day < today || daysBetween(today, day) > r.maxDays) return [];
  const earliest = now + r.minNoticeMins * 60_000;
  const dur = r.duration * 60_000, buf = r.buffer * 60_000, step = Math.max(5, r.step) * 60_000;
  const out: number[] = [];
  for (const w of hours.days[weekday(day)] ?? []) {
    const ws = istInstant(day, w.start), we = istInstant(day, w.end);
    for (let s = ws; s + dur <= we; s += step) {
      if (s < earliest) continue;
      const e = s + dur;
      if (busy.some((b) => b.start < e + buf && b.end > s - buf)) continue;
      out.push(s);
    }
  }
  return out;
}
