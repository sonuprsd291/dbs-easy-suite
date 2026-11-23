export type PipelineDateRange = { from: string; to: string };
export type PipelineDateBounds = { from: number; until?: number };

function localDay(value: unknown): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const day = new Date(`${value}T00:00:00`);
  if (!Number.isFinite(day.getTime())) return null;
  const [year, month, date] = value.split("-").map(Number);
  return year > 0 && day.getFullYear() === year && day.getMonth() + 1 === month && day.getDate() === date ? day : null;
}

export function customDateBounds(range: PipelineDateRange | null | undefined): PipelineDateBounds | null {
  const first = localDay(range?.from);
  const last = localDay(range?.to);
  if (!first || !last || first > last) return null;
  // The end date is inclusive. Adding a calendar day also handles daylight-saving transitions.
  last.setDate(last.getDate() + 1);
  last.setHours(0, 0, 0, 0);
  return { from: first.getTime(), until: last.getTime() };
}

export function pipelineDateBounds(period: string, range?: PipelineDateRange | null, now = new Date()): PipelineDateBounds | null {
  if (period === "all") return null;
  if (period === "custom") return customDateBounds(range);
  if (period === "today") {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return { from: start.getTime() };
  }
  return { from: now.getTime() - (period === "7d" ? 7 : 30) * 86_400_000 };
}

export function matchesPipelineDate(timestamp: string, bounds: PipelineDateBounds | null): boolean {
  if (!bounds) return true;
  const time = Date.parse(timestamp);
  return time >= bounds.from && (bounds.until === undefined || time < bounds.until);
}

export function formatPipelineRange(range: PipelineDateRange) {
  const from = localDay(range.from);
  const to = localDay(range.to);
  if (!from || !to || from > to) return "";
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).formatRange(from, to);
}
