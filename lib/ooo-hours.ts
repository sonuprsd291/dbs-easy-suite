/** Working-hours maths for the out-of-office reply (pure, safe to import in the browser). */
export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Hours = Record<(typeof DAYS)[number], { open: string; close: string } | null>;

export const DEFAULT_HOURS: Hours = {
  mon: { open: "10:00", close: "19:00" }, tue: { open: "10:00", close: "19:00" }, wed: { open: "10:00", close: "19:00" },
  thu: { open: "10:00", close: "19:00" }, fri: { open: "10:00", close: "19:00" }, sat: { open: "10:00", close: "19:00" }, sun: null,
};
export const DEFAULT_MESSAGE = "Hi {{name}}, thanks for your message. Our team is away right now. We're back {{opens}} and will reply as soon as we're in.";

const mins = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return (h || 0) * 60 + (m || 0); };

export function parseHours(raw: string | null): Hours {
  try {
    const o = JSON.parse(raw ?? "");
    const out = { ...DEFAULT_HOURS };
    for (const d of DAYS) {
      const v = o?.[d];
      out[d] = v && /^\d{1,2}:\d{2}$/.test(v.open) && /^\d{1,2}:\d{2}$/.test(v.close) ? { open: v.open, close: v.close } : o && d in o ? null : DEFAULT_HOURS[d];
    }
    return out;
  } catch { return DEFAULT_HOURS; }
}

/** Day index (0 = Monday) and minutes since midnight at a moment in a timezone. */
function localParts(t: number, tz: string): { day: number; min: number } {
  let parts: Intl.DateTimeFormatPart[];
  try { parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t)); }
  catch { parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t)); }
  const get = (k: string) => parts.find((p) => p.type === k)?.value ?? "";
  const day = DAYS.indexOf(get("weekday").slice(0, 3).toLowerCase() as (typeof DAYS)[number]);
  return { day: day < 0 ? 0 : day, min: (Number(get("hour")) % 24) * 60 + Number(get("minute")) };
}

export function isOpen(t: number, tz: string, hours: Hours): boolean {
  const { day, min } = localParts(t, tz);
  const h = hours[DAYS[day]];
  return !!h && min >= mins(h.open) && min < mins(h.close);
}

const fmt12 = (hhmm: string) => { const m = mins(hhmm); const h = Math.floor(m / 60); return `${h % 12 || 12}${m % 60 ? ":" + String(m % 60).padStart(2, "0") : ""} ${h < 12 ? "am" : "pm"}`; };
const LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** "today at 10 am", "tomorrow at 10 am", "on Monday at 10 am" */
export function nextOpening(t: number, tz: string, hours: Hours): string {
  const { day, min } = localParts(t, tz);
  for (let i = 0; i <= 7; i++) {
    const d = (day + i) % 7;
    const h = hours[DAYS[d]];
    if (!h || (i === 0 && min >= mins(h.open))) continue;
    return `${i === 0 ? "today" : i === 1 ? "tomorrow" : `on ${LONG[d]}`} at ${fmt12(h.open)}`;
  }
  return "soon";
}

