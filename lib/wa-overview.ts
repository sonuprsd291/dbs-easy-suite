/** The WhatsApp app's first screen: what was sent and what came of it in a period, what's going on now, and what needs a look. */
import { getDb, type PublicUser } from "@/lib/db";
import { getWAConfig } from "@/lib/config";
import { broadcasts, periodResults, statsOf, type Cost, type WaBroadcast } from "@/lib/wa-marketing";
import { waSequences } from "@/lib/wa-sequences";
import { consentCounts } from "@/lib/wa-consent";
import { visibleResults } from "@/lib/marketing/visible";
import { noResults, type Results } from "@/lib/marketing/attribution";
import type { Alert } from "@/lib/wa-health";

const DAY = 864e5, IST = 330 * 60_000;
export const PERIODS = [7, 30, 90];
export const periodOf = (raw: string | null) => (PERIODS.includes(Number(raw)) ? Number(raw) : 30);
/** Whole days in India: 7 days = today and the six before it */
export const periodStart = (days: number, now = Date.now()) => Math.floor((now + IST) / DAY) * DAY - IST - (days - 1) * DAY;
export type Totals = { sent: number; read: number; replied: number; failed: number; optedOut: number; cost: Cost };

/** Messages sent in a period (broadcasts and automated ones), and what people did with those messages since */
export function totals(from: number, to: number): Totals {
  const d = getDb(), a = { from: new Date(from).toISOString(), to: new Date(to).toISOString() };
  const r = d.prepare(`SELECT COALESCE(SUM(status IN ('sent','delivered','read')), 0) AS sent, COALESCE(SUM(status = 'read'), 0) AS read, COALESCE(SUM(repliedAt IS NOT NULL AND status <> 'failed'), 0) AS replied,
    COALESCE(SUM(status = 'failed'), 0) AS failed, COALESCE(SUM(optedOutAt IS NOT NULL), 0) AS optedOut, COALESCE(SUM(cost), 0) AS rupees, COALESCE(SUM(charged), 0) AS charged, COALESCE(SUM(charged = 1 AND cost IS NULL), 0) AS unknown
    FROM BroadcastRecipient WHERE sentAt >= @from AND sentAt < @to`).get(a) as Omit<Totals, "cost"> & Cost;
  const { rupees, charged, unknown, ...rest } = r;
  return { ...rest, cost: { rupees, charged, unknown } };
}

const sum = (all: Iterable<Results>) => { const t = noResults(); for (const r of all) for (const k of Object.keys(t) as (keyof Results)[]) t[k] += r[k]; return t; };
const row = (b: WaBroadcast) => { const s = statsOf(b); return { id: b.id, name: b.name, status: b.status, scheduledAt: b.scheduledAt, at: b.startedAt ?? b.createdAt, total: b.total, left: s.queued, sent: s.sent + s.delivered + s.read, read: s.read, replied: s.replied }; };

export function overview(user: PublicUser, days: number, now = Date.now()) {
  const from = periodStart(days, now), all = broadcasts.all(), series = waSequences.all();
  const by = periodResults(from, now), names = new Map<string, { name: string; href: string }>([...all.map((b) => [b.id, { name: b.name, href: `/whatsapp/broadcasts/${b.id}` }] as const), ...series.map((s) => [s.id, { name: s.name, href: `/whatsapp/sequences/${s.id}` }] as const)]);
  // Money first, then leads: only what this person may see decides the order
  const best = [...by].flatMap(([id, r]) => { const n = names.get(id); return n ? [{ id, ...n, results: visibleResults(user, r) }] : []; })
    .filter((x) => x.results.revenue || x.results.leads || x.results.won)
    .sort((a, b) => (b.results.revenue ?? 0) - (a.results.revenue ?? 0) || (b.results.won ?? 0) - (a.results.won ?? 0) || (b.results.leads ?? 0) - (a.results.leads ?? 0)).slice(0, 3);
  const c = getWAConfig(), t = totals(from, now);
  const alerts: Alert[] = [
    ...all.filter((b) => b.note && (b.status === "paused" || b.status === "draft")).slice(0, 3).map((b) => ({ id: b.id, bad: b.status === "paused", text: `${b.name}: ${b.note}`, href: `/whatsapp/broadcasts/${b.id}` })),
    ...series.filter((s) => s.note && !s.active).slice(0, 3).map((s) => ({ id: s.id, bad: true, text: `${s.name}: ${s.note}`, href: `/whatsapp/sequences/${s.id}` })),
  ];
  return {
    days, connected: !!(c.phoneNumberId && c.accessToken), started: all.length > 0 || series.length > 0,
    now: t, before: totals(from - days * DAY, from), results: visibleResults(user, sum(by.values())), best, alerts, consent: consentCounts(),
    live: {
      broadcasts: all.filter((b) => b.status === "sending" || b.status === "scheduled").sort((a, b) => (a.scheduledAt ?? "").localeCompare(b.scheduledAt ?? "")).slice(0, 5).map(row),
      series: series.filter((s) => s.active).slice(0, 5).map((s) => ({ id: s.id, name: s.name, people: waSequences.people(s.id).active })),
    },
    latest: all.filter((b) => b.status === "done" || b.status === "cancelled").slice(0, 3).map(row),
  };
}
