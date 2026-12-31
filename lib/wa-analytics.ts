/** The WhatsApp app's numbers in detail: over time, step by step, why messages failed, and side by side by message, template and audience. */
import { getDb, type PublicUser } from "@/lib/db";
import { broadcasts, messageKey, periodResults, type Cost } from "@/lib/wa-marketing";
import { waSequences } from "@/lib/wa-sequences";
import { periodStart } from "@/lib/wa-overview";
import { segments } from "@/lib/marketing/segments";
import { visibleResults } from "@/lib/marketing/visible";
import { noResults, type Results } from "@/lib/marketing/attribution";

const DAY = 864e5;
type Numbers = { sent: number; delivered: number; read: number; replied: number; optedOut: number; failed: number; /** Delivered, but Meta hasn't said if it charged */ unreported: number; cost: Cost };
type Group = Numbers & { id: string; name: string; href?: string; results: Results };
const SUMS = `COALESCE(SUM(status IN ('sent','delivered','read')), 0) AS sent, COALESCE(SUM(status IN ('delivered','read')), 0) AS delivered, COALESCE(SUM(status = 'read'), 0) AS read,
  COALESCE(SUM(repliedAt IS NOT NULL AND status <> 'failed'), 0) AS replied, COALESCE(SUM(optedOutAt IS NOT NULL), 0) AS optedOut, COALESCE(SUM(status = 'failed'), 0) AS failed,
  COALESCE(SUM(status IN ('delivered','read') AND charged IS NULL), 0) AS unreported,
  COALESCE(SUM(cost), 0) AS rupees, COALESCE(SUM(charged), 0) AS charged, COALESCE(SUM(charged = 1 AND cost IS NULL), 0) AS unknown`;

const empty = (id: string, name: string, href?: string): Group => ({ id, name, href, sent: 0, delivered: 0, read: 0, replied: 0, optedOut: 0, failed: 0, unreported: 0, cost: { rupees: 0, charged: 0, unknown: 0 }, results: noResults() });
function add(g: Group, n: Numbers, r: Results) {
  for (const k of ["sent", "delivered", "read", "replied", "optedOut", "failed", "unreported"] as const) g[k] += n[k];
  for (const k of ["rupees", "charged", "unknown"] as const) g.cost[k] += n.cost[k];
  for (const k of Object.keys(r) as (keyof Results)[]) g.results[k] += r[k];
}
const day = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

export function analytics(user: PublicUser, days: number, now = Date.now()) {
  const d = getDb(), from = periodStart(days, now), a = { from: new Date(from).toISOString(), to: new Date(now).toISOString() };
  const IN = "FROM BroadcastRecipient WHERE sentAt >= @from AND sentAt <= @to";

  // Every message sent in the period, plus the ones sent earlier that brought something in it
  const results = periodResults(from, now, true), rows = new Map<string, { broadcastId: string; stepId: string | null; n: Numbers }>();
  for (const { broadcastId, stepId, rupees, charged, unknown, ...n } of d.prepare(`SELECT broadcastId, stepId, ${SUMS} ${IN} GROUP BY broadcastId, stepId`).all(a) as (Omit<Numbers, "cost"> & Cost & { broadcastId: string; stepId: string | null })[])
    rows.set(messageKey(broadcastId, stepId), { broadcastId, stepId, n: { ...n, cost: { rupees, charged, unknown } } });
  for (const key of results.keys()) if (!rows.has(key)) { const [broadcastId, stepId] = key.split("|"); rows.set(key, { broadcastId, stepId: stepId || null, n: empty("", "") }); }

  const sent = new Map(broadcasts.all(10_000).map((b) => [b.id, b])), series = new Map(waSequences.all().map((s) => [s.id, s])), segs = new Map(segments.all().map((s) => [s.id, s.name]));
  const total = empty("", ""), message = new Map<string, Group>(), template = new Map<string, Group>(), audience = new Map<string, Group>();
  const into = (m: Map<string, Group>, id: string, name: string, href?: string) => { let g = m.get(id); if (!g) m.set(id, g = empty(id, name, href)); return g; };
  for (const [key, { broadcastId, stepId, n }] of rows) {
    const b = sent.get(broadcastId), s = series.get(broadcastId), r = results.get(key) ?? noResults();
    const tpl = b?.template.name ?? s?.steps.find((x) => x.id === stepId)?.template.name;
    const who = s ? "Automated messages" : !b || !b.app ? "Picked in the CRM" : b.audience.follow ? "People from an earlier broadcast" : b.audience.everyone ? "Everyone" : b.audience.segmentIds.map((x) => segs.get(x) ?? "Deleted segment").sort().join(", ") || "Not known";
    add(total, n, r);
    add(into(message, broadcastId, b?.name ?? s?.name ?? "Deleted", b ? `/whatsapp/broadcasts/${b.id}` : s ? `/whatsapp/sequences/${s.id}` : undefined), n, r);
    add(into(template, tpl ?? "", tpl ?? "Messages since removed"), n, r);
    add(into(audience, who, who), n, r);
  }
  const show = (g: Group) => {
    const r = visibleResults(user, g.results), c = g.cost;
    return { ...g, results: r, /** Only when every charge is known, else it would look cheaper than it was */ perLead: r.leads && c.charged && !c.unknown && !g.unreported ? c.rupees / r.leads : null };
  };
  const list = (m: Map<string, Group>) => [...m.values()].sort((x, y) => y.sent - x.sent || y.results.leads - x.results.leads).slice(0, 100).map(show);

  // Days, or weeks when there would be too many days to read
  const size = days > 31 ? 7 : 1, trend = Array.from({ length: Math.ceil(days / size) }, (_, i) => ({ label: day(from + i * size * DAY), sent: 0, read: 0, replied: 0 }));
  for (const r of d.prepare(`SELECT date(sentAt, '+330 minutes') AS day, ${SUMS} ${IN} GROUP BY day`).all(a) as (Numbers & { day: string })[]) {
    const t = trend[Math.floor((Date.parse(`${r.day}T00:00:00+05:30`) - from) / DAY / size)];
    if (t) { t.sent += r.sent; t.read += r.read; t.replied += r.replied; }
  }
  const failures = d.prepare(`SELECT COALESCE(NULLIF(TRIM(error), ''), 'WhatsApp gave no reason') AS reason, COUNT(*) AS n ${IN} AND status = 'failed' GROUP BY reason ORDER BY n DESC LIMIT 6`).all(a) as { reason: string; n: number }[];
  return { days, weekly: size === 7, total: show(total), trend, failures, by: { message: list(message), template: list(template), audience: list(audience) } };
}
