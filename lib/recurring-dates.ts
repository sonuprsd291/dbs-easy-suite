/** Recurring invoice schedule maths: pure, used by the server and the screens. */

export type Frequency = "weekly" | "monthly" | "quarterly" | "halfyearly" | "yearly";
export const FREQUENCIES: { id: Frequency; label: string; months?: number; days?: number }[] = [
  { id: "weekly", label: "Every week", days: 7 },
  { id: "monthly", label: "Every month", months: 1 },
  { id: "quarterly", label: "Every 3 months", months: 3 },
  { id: "halfyearly", label: "Every 6 months", months: 6 },
  { id: "yearly", label: "Every year", months: 12 },
];

// ── dates ────────────────────────────────────────────────────────────────────

const ymd = (y: number, m: number, day: number) => {
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day, last))).toISOString().slice(0, 10);
};
/** The date after `date` for this schedule, keeping the start date's day of month. */
export function advance(date: string, f: Frequency, anchorDay: number): string {
  const spec = FREQUENCIES.find((x) => x.id === f)!;
  const t = new Date(date + "T00:00:00Z");
  if (spec.days) return new Date(t.getTime() + spec.days * 864e5).toISOString().slice(0, 10);
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + spec.months!, anchorDay);
}
const anchor = (r: { startDate: string }) => Number(r.startDate.slice(8, 10));
export function upcoming(r: { nextDate: string; frequency: Frequency; startDate: string; endDate: string | null; maxCount: number | null; count: number }, n = 4): string[] {
  const out: string[] = [];
  let x = r.nextDate, c = r.count;
  while (out.length < n && (!r.endDate || x <= r.endDate) && (!r.maxCount || c < r.maxCount)) { out.push(x); x = advance(x, r.frequency, anchor(r)); c++; }
  return out;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Fill {month}, {year}, {period}… from the date the invoice is for. */
export function fillPeriod(text: string, date: string, f: Frequency, anchorDay: number): string {
  const t = new Date(date + "T00:00:00Z"), m = t.getUTCMonth(), y = t.getUTCFullYear();
  const end = new Date(Date.parse(advance(date, f, anchorDay) + "T00:00:00Z") - 864e5);
  const short = (x: Date) => `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()].slice(0, 3)} ${x.getUTCFullYear()}`;
  const period = f === "monthly" && anchorDay === 1 ? `${MONTHS[m]} ${y}` : `${short(t)} – ${short(end)}`;
  const vars: Record<string, string> = {
    month: MONTHS[m], month_short: MONTHS[m].slice(0, 3), year: String(y), next_month: MONTHS[(m + 1) % 12],
    period, date: short(t),
  };
  return text.replace(/\{(\w+)\}/g, (all, k: string) => vars[k] ?? all);
}

