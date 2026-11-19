/**
 * How a task repeats. Besides the fixed choices, "days:1,3,5" repeats on chosen weekdays
 * (0 = Sunday … 6 = Saturday), e.g. every Monday, Wednesday and Friday.
 * Pure: used by the screens and the server.
 */
export type RepeatBase = "none" | "daily" | "weekdays" | "weekly" | "monthly";
export type Repeat = RepeatBase | `days:${string}`;

export const REPEAT_BASES: RepeatBase[] = ["none", "daily", "weekdays", "weekly", "monthly"];
export const BASE_LABEL: Record<RepeatBase, string> = { none: "Doesn't repeat", daily: "Every day", weekdays: "Every weekday (Mon–Fri)", weekly: "Every week", monthly: "Every month" };
export const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** Display order: Monday first, as people plan their week. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

/** The chosen weekdays of a "days:" repeat, or null for the other kinds. */
export function repeatDays(r: string): number[] | null {
  const m = /^days:([0-6](?:,[0-6])*)$/.exec(r);
  return m ? [...new Set(m[1].split(",").map(Number))].sort((a, b) => a - b) : null;
}

/** "days:" code for a set of weekdays (none chosen = doesn't repeat; all seven = every day). */
export function daysRepeat(days: number[]): Repeat {
  const set = [...new Set(days.filter((d) => d >= 0 && d <= 6))].sort((a, b) => a - b);
  if (!set.length) return "none";
  if (set.length === 7) return "daily";
  return `days:${set.join(",")}`;
}

export const validRepeat = (r: unknown): r is Repeat => typeof r === "string" && (REPEAT_BASES.includes(r as RepeatBase) || repeatDays(r) !== null);

/** "Every Mon, Wed and Fri" / "Every weekday (Mon–Fri)" … */
export function repeatLabel(r: string): string {
  const days = repeatDays(r);
  if (!days) return BASE_LABEL[r as RepeatBase] ?? BASE_LABEL.none;
  const names = WEEK_ORDER.filter((d) => days.includes(d)).map((d) => DAY_SHORT[d]);
  return `Every ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]}`;
}

/** Mid-sentence form: "every Mon, Wed and Fri", "every weekday (Mon–Fri)". */
export const repeatPhrase = (r: string) => { const l = repeatLabel(r); return l.charAt(0).toLowerCase() + l.slice(1); };

/** Steps a date (UTC midnight) to the next occurrence. */
export function stepRepeat(dt: Date, r: string, monthDay: number) {
  const days = repeatDays(r);
  if (days) { do dt.setUTCDate(dt.getUTCDate() + 1); while (!days.includes(dt.getUTCDay())); }
  else if (r === "daily") dt.setUTCDate(dt.getUTCDate() + 1);
  else if (r === "weekdays") { do dt.setUTCDate(dt.getUTCDate() + 1); while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6); }
  else if (r === "weekly") dt.setUTCDate(dt.getUTCDate() + 7);
  else { dt.setUTCDate(1); dt.setUTCMonth(dt.getUTCMonth() + 1); dt.setUTCDate(Math.min(monthDay, new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate())); }
}
