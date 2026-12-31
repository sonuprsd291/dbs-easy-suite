/** One broadcast's numbers for its graphs: how reads and replies built up, the hour people read it, who it didn't reach and how it did against the others. */
import { getDb } from "@/lib/db";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** The graph covers the first week. Later reads and replies still count in the totals. */
const WINDOW = 7 * DAY;
const STEPS = [5 * MIN, 15 * MIN, 30 * MIN, HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR];

export type Rates = { broadcasts: number; sent: number; read: number; replied: number; optedOut: number };
export type BroadcastReport = {
  /** Running totals of people, by time since each person was sent the message */
  timeline: { label: string; read: number; replied: number }[];
  /** Reads by hour of the day in India, midnight first */
  hours: number[];
  /** Half of the people who read (or replied) had done it within this many minutes */
  readMinutes: number | null; replyMinutes: number | null;
  /** Read, but from before the time of a read was kept */
  untimed: number;
  /** Delivered, but Meta hasn't said if it charged */
  unreported: number;
  missed: { reason: string; n: number }[];
  /** Every other broadcast that went out, added together */
  others: Rates | null;
};

const since = (ms: number) => {
  const d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / HOUR), m = Math.round((ms % HOUR) / MIN);
  return d ? `${d}d${h ? ` ${h}h` : ""}` : h ? `${h}h${m ? ` ${m}m` : ""}` : `${m} min`;
};
const middle = (sorted: number[]) => {
  if (!sorted.length) return null;
  const i = sorted.length >> 1;
  return Math.max(1, Math.round((sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2) / MIN));
};

export function broadcastReport(id: string, now = Date.now()): BroadcastReport {
  const d = getDb();
  const rows = d.prepare("SELECT sentAt, CASE WHEN status = 'read' THEN readAt END AS readAt, repliedAt, status, charged FROM BroadcastRecipient WHERE broadcastId = ? AND status IN ('sent', 'delivered', 'read') AND sentAt IS NOT NULL").all(id) as
    { sentAt: string; readAt: string | null; repliedAt: string | null; status: string; charged: number | null }[];
  const after = (at: "readAt" | "repliedAt") => rows.flatMap((r) => (r[at] ? [Math.max(0, Date.parse(r[at]) - Date.parse(r.sentAt))] : [])).sort((a, b) => a - b);
  const reads = after("readAt"), replies = after("repliedAt");

  const shown = [...reads, ...replies].filter((x) => x <= WINDOW), timeline: BroadcastReport["timeline"] = [];
  if (shown.length) {
    const span = Math.max(...shown), step = STEPS.find((s) => span / s <= 24) ?? STEPS[STEPS.length - 1];
    // At least six steps, so one quick reply still makes a readable graph, but never past the present
    const first = Math.min(...rows.map((r) => Date.parse(r.sentAt)));
    const steps = Math.max(1, Math.ceil(span / step), Math.min(6, Math.ceil((now - first) / step)));
    const by = (list: number[], t: number) => list.filter((x) => x <= t).length;
    timeline.push({ label: "Sent", read: 0, replied: 0 });
    for (let i = 1; i <= steps; i++) timeline.push({ label: since(i * step), read: by(reads, i * step), replied: by(replies, i * step) });
  }

  const hours = Array<number>(24).fill(0);
  for (const r of rows) if (r.readAt) hours[new Date(Date.parse(r.readAt) + 330 * MIN).getUTCHours()]++;

  const o = d.prepare(`SELECT COUNT(DISTINCT r.broadcastId) AS broadcasts, COUNT(*) AS sent, COALESCE(SUM(r.status = 'read'), 0) AS read, COALESCE(SUM(r.repliedAt IS NOT NULL), 0) AS replied, COALESCE(SUM(r.optedOutAt IS NOT NULL), 0) AS optedOut
    FROM BroadcastRecipient r JOIN Broadcast b ON b.id = r.broadcastId WHERE b.id <> ? AND b.status IN ('done', 'cancelled') AND r.status IN ('sent', 'delivered', 'read')`).get(id) as Rates;
  return {
    timeline, hours, readMinutes: middle(reads), replyMinutes: middle(replies),
    untimed: rows.filter((r) => r.status === "read" && !r.readAt).length,
    unreported: rows.filter((r) => r.status !== "sent" && r.charged == null).length,
    missed: d.prepare(`SELECT COALESCE(NULLIF(TRIM(error), ''), 'WhatsApp gave no reason') AS reason, COUNT(*) AS n FROM BroadcastRecipient
      WHERE broadcastId = ? AND status IN ('failed', 'skipped') GROUP BY reason ORDER BY n DESC, reason LIMIT 8`).all(id) as { reason: string; n: number }[],
    others: o.sent ? o : null,
  };
}
