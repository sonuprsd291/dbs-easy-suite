import db from "@/lib/db";
import { SOURCE_OPTIONS, getValue } from "@/lib/lead-fields";

type Row = Record<string, unknown> & {
  id: string; value: number; source: string | null; stageId: string; assignedTo: string | null;
  createdAt: string; updatedAt: string; stageChangedAt: string | null; utmCampaign: string | null;
};
type StageRow = { id: string; name: string; color: string; position: number; type: string };

export type Opts = { days: number | null; owner: string; meId: string; member?: boolean; tzMin: number; breakdown: string };
export type Bucket = { key: string; label: string };

const DAY = 86400000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function buildStats(o: Opts) {
  const now = Date.now();
  const off = o.tzMin * 60000;
  const local = (t: number | string) => new Date((typeof t === "number" ? t : Date.parse(t)) + off);
  const dayKey = (t: number | string) => local(t).toISOString().slice(0, 10);

  const stages = db.query<StageRow>("SELECT * FROM Stage ORDER BY position ASC");
  const typeOf = new Map(stages.map((s) => [s.id, s.type]));
  const users = db.user.findAll().filter((u) => u.active);
  const nameOf = new Map(users.map((u) => [u.id, u.name]));

  let leads = db.query<Row>("SELECT * FROM Lead");
  if (o.owner === "me") leads = leads.filter((l) => l.assignedTo === o.meId);
  else if (o.owner === "none") leads = leads.filter((l) => !l.assignedTo);
  else if (o.owner !== "all") leads = leads.filter((l) => l.assignedTo === o.owner);

  const first = leads.reduce((m, l) => Math.min(m, Date.parse(l.createdAt)), now);
  const start = o.days ? now - o.days * DAY : Math.min(first, now - 30 * DAY);
  const span = now - start;
  const prevStart = o.days ? start - span : null;
  const inRange = (t: number | string, a: number, b: number) => { const x = typeof t === "number" ? t : Date.parse(t); return x >= a && x < b; };
  const closedAt = (l: Row) => Date.parse(l.stageChangedAt || l.updatedAt);
  const isWon = (l: Row) => typeOf.get(l.stageId) === "won";
  const isLost = (l: Row) => typeOf.get(l.stageId) === "lost";

  // ── buckets ──
  const unit: "day" | "week" | "month" = !o.days ? "month" : o.days <= 31 ? "day" : o.days <= 90 ? "week" : "month";
  const bucketKey = (t: number | string) => {
    const d = local(t);
    if (unit === "day") return d.toISOString().slice(0, 10);
    if (unit === "month") return d.toISOString().slice(0, 7);
    const wd = (d.getUTCDay() + 6) % 7; // Monday start
    return new Date(d.getTime() - wd * DAY).toISOString().slice(0, 10);
  };
  const bucketLabel = (k: string) => {
    if (unit === "month") return `${MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(2, 4)}`;
    return `${Number(k.slice(8, 10))} ${MONTHS[Number(k.slice(5, 7)) - 1]}`;
  };
  const buckets: Bucket[] = [];
  const seen = new Set<string>();
  for (let t = start; t <= now + DAY / 2; t += unit === "day" ? DAY : unit === "week" ? 7 * DAY : 27 * DAY) {
    const k = bucketKey(t);
    if (!seen.has(k)) { seen.add(k); buckets.push({ key: k, label: bucketLabel(k) }); }
  }
  const lastK = bucketKey(now);
  if (!seen.has(lastK)) buckets.push({ key: lastK, label: bucketLabel(lastK) });
  const idx = new Map(buckets.map((b, i) => [b.key, i]));
  const series = buckets.map((b) => ({ ...b, leads: 0, won: 0, lost: 0, wonValue: 0 }));

  const created = leads.filter((l) => inRange(l.createdAt, start, now + 1));
  for (const l of created) { const i = idx.get(bucketKey(l.createdAt)); if (i !== undefined) series[i].leads++; }
  const wonNow = leads.filter((l) => isWon(l) && inRange(closedAt(l), start, now + 1));
  const lostNow = leads.filter((l) => isLost(l) && inRange(closedAt(l), start, now + 1));
  for (const l of wonNow) { const i = idx.get(bucketKey(closedAt(l))); if (i !== undefined) { series[i].won++; series[i].wonValue += l.value || 0; } }
  for (const l of lostNow) { const i = idx.get(bucketKey(closedAt(l))); if (i !== undefined) series[i].lost++; }

  // ── headline numbers (current vs previous period) ──
  const sum = (xs: Row[]) => xs.reduce((s, l) => s + (l.value || 0), 0);
  const period = (a: number, b: number) => {
    const c = leads.filter((l) => inRange(l.createdAt, a, b));
    const w = leads.filter((l) => isWon(l) && inRange(closedAt(l), a, b));
    const x = leads.filter((l) => isLost(l) && inRange(closedAt(l), a, b));
    return { leads: c.length, won: w.length, wonValue: sum(w), lost: x.length, winRate: w.length + x.length ? (w.length / (w.length + x.length)) * 100 : null, avgDeal: w.length ? sum(w) / w.length : null };
  };
  const cur = period(start, now + 1);
  const prev = prevStart !== null ? period(prevStart, start) : null;
  const open = leads.filter((l) => typeOf.get(l.stageId) === "open" || !typeOf.get(l.stageId) || (typeOf.get(l.stageId) !== "won" && typeOf.get(l.stageId) !== "lost"));
  const kpis = { cur, prev, totalLeads: leads.length, openLeads: open.length, pipelineValue: sum(open) };

  // ── pipeline snapshot ──
  const stageRows = stages.map((s) => {
    const ls = leads.filter((l) => l.stageId === s.id);
    return { id: s.id, name: s.name, color: s.color, type: s.type, count: ls.length, value: sum(ls) };
  });

  // ── by source / owner / campaign ──
  const label = new Map(SOURCE_OPTIONS.map((s) => [s.value, s.label]));
  const group = (keyOf: (l: Row) => string, labelOf: (k: string) => string, max = 8) => {
    const m = new Map<string, { leads: number; won: number; value: number }>();
    for (const l of created) {
      const k = keyOf(l);
      const g = m.get(k) ?? { leads: 0, won: 0, value: 0 };
      g.leads++;
      if (isWon(l)) { g.won++; g.value += l.value || 0; }
      m.set(k, g);
    }
    const rows = [...m.entries()].map(([k, g]) => ({ key: k, label: labelOf(k), ...g })).sort((a, b) => b.leads - a.leads);
    if (rows.length <= max) return rows;
    const rest = rows.slice(max - 1).reduce((a, r) => ({ leads: a.leads + r.leads, won: a.won + r.won, value: a.value + r.value }), { leads: 0, won: 0, value: 0 });
    return [...rows.slice(0, max - 1), { key: "__other", label: "Other", ...rest }];
  };
  const sources = group((l) => l.source || "unknown", (k) => label.get(k) ?? (k === "unknown" ? "Unknown" : k));
  const campaigns = group((l) => (l.utmCampaign || "").trim() || "—", (k) => (k === "—" ? "No campaign" : k));

  const team = [...users.map((u) => u.id), "none"].map((id) => {
    const mine = leads.filter((l) => (id === "none" ? !l.assignedTo : l.assignedTo === id));
    const c = mine.filter((l) => inRange(l.createdAt, start, now + 1));
    const w = mine.filter((l) => isWon(l) && inRange(closedAt(l), start, now + 1));
    return { id, name: id === "none" ? "Unassigned" : nameOf.get(id) ?? "?", leads: c.length, won: w.length, wonValue: sum(w), open: mine.filter((l) => open.includes(l)).length };
  }).filter((r) => r.leads || r.won || r.open).sort((a, b) => b.leads - a.leads);

  // ── when leads arrive: weekday × hour (local time) ──
  const heat: number[][] = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const l of created) { const d = local(l.createdAt); heat[(d.getUTCDay() + 6) % 7][d.getUTCHours()]++; }

  // ── tasks ──
  const today = dayKey(now);
  let tasks = db.task.list({ status: "all" });
  if (o.owner === "me") tasks = tasks.filter((t) => t.assigneeId === o.meId);
  else if (o.owner === "none") tasks = tasks.filter((t) => !t.assigneeId);
  else if (o.owner !== "all") tasks = tasks.filter((t) => t.assigneeId === o.owner);
  const openTasks = tasks.filter((t) => !t.done);
  const taskStats = {
    open: openTasks.length,
    overdue: openTasks.filter((t) => t.dueAt && dayKey(t.dueAt) < today).length,
    dueToday: openTasks.filter((t) => t.dueAt && dayKey(t.dueAt) === today).length,
    noDate: openTasks.filter((t) => !t.dueAt).length,
    doneInRange: tasks.filter((t) => t.done && (t as unknown as { completedAt?: string }).completedAt && inRange((t as unknown as { completedAt: string }).completedAt, start, now + 1)).length,
  };

  // ── WhatsApp (whole inbox; not split by owner) ──
  // Team members only count chats that belong to leads assigned to them
  const mine = o.member ? " AND conversationId IN (SELECT c.id FROM Conversation c JOIN Lead l ON l.id = c.leadId WHERE l.assignedTo = ?)" : "";
  const mineC = o.member ? " AND id IN (SELECT c.id FROM Conversation c JOIN Lead l ON l.id = c.leadId WHERE l.assignedTo = ?)" : "";
  const msgs = db.query<{ direction: string; createdAt: string }>(`SELECT direction, createdAt FROM Message WHERE direction != 'note' AND createdAt >= ?${mine}`, new Date(start).toISOString(), ...(o.member ? [o.meId] : []));
  const wa = buckets.map((b) => ({ ...b, inbound: 0, outbound: 0 }));
  for (const m of msgs) { const i = idx.get(bucketKey(m.createdAt)); if (i !== undefined) wa[i][m.direction === "inbound" ? "inbound" : "outbound"]++; }
  const convo = db.query<{ total: number; fresh: number; unread: number }>(
    `SELECT COUNT(*) AS total, SUM(CASE WHEN createdAt >= ? THEN 1 ELSE 0 END) AS fresh, SUM(CASE WHEN unread > 0 THEN 1 ELSE 0 END) AS unread FROM Conversation WHERE 1=1${mineC}`, new Date(start).toISOString(), ...(o.member ? [o.meId] : []))[0];
  const whatsapp = { series: wa, conversations: convo?.total ?? 0, newConversations: convo?.fresh ?? 0, unread: convo?.unread ?? 0, inbound: wa.reduce((s, x) => s + x.inbound, 0), outbound: wa.reduce((s, x) => s + x.outbound, 0) };

  // ── breakdown by any field ──
  const bk = o.breakdown || "source";
  const keyOfField = (l: Row): string => {
    if (bk === "stage") return stages.find((s) => s.id === l.stageId)?.name ?? "—";
    if (bk === "owner") return l.assignedTo ? nameOf.get(l.assignedTo) ?? "?" : "Unassigned";
    if (bk === "source") return label.get(l.source || "") ?? (l.source || "Unknown");
    return (getValue(l, bk) || "").trim() || "—";
  };
  const breakdown = { field: bk, rows: group(keyOfField, (k) => (k === "—" ? "Not set" : k)) };

  // ── response time (new leads in range → first WhatsApp/email reply) + why leads were lost ──
  const inScope = leads.filter((l) => inRange(l.createdAt, start, now + 1));
  const mins = (l: Row) => Math.max(0, (Date.parse(String(l.firstResponseAt)) - Date.parse(l.createdAt)) / 60000);
  const replied = inScope.filter((l) => l.firstResponseAt);
  const byOwner = new Map<string, { name: string; total: number; n: number }>();
  for (const l of replied) {
    const k = l.assignedTo ?? "none";
    const e = byOwner.get(k) ?? { name: l.assignedTo ? nameOf.get(l.assignedTo) ?? "?" : "Unassigned", total: 0, n: 0 };
    e.total += mins(l); e.n++; byOwner.set(k, e);
  }
  const median = (a: number[]) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.floor(s.length / 2)]); };
  const response = {
    leads: inScope.length, replied: replied.length,
    medianMinutes: median(replied.map(mins)),
    within1h: replied.length ? Math.round((replied.filter((l) => mins(l) <= 60).length / replied.length) * 100) : null,
    waiting: inScope.filter((l) => !l.firstResponseAt && !isWon(l) && !isLost(l)).length,
    byOwner: [...byOwner.values()].map((e) => ({ name: e.name, avgMinutes: Math.round(e.total / e.n), replied: e.n })).sort((a, b) => a.avgMinutes - b.avgMinutes),
  };
  const lostMap = new Map<string, number>();
  for (const l of leads.filter((x) => isLost(x) && inRange(closedAt(x), start, now + 1))) {
    const r = String(l.lostReason || "").trim() || "No reason given";
    lostMap.set(r, (lostMap.get(r) ?? 0) + 1);
  }
  const lostReasons = [...lostMap.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count).slice(0, 8);

  return {
    range: { days: o.days, from: new Date(start).toISOString(), unit },
    kpis, series, stages: stageRows, sources, campaigns, team, heat, tasks: taskStats, whatsapp, breakdown, response, lostReasons,
  };
}
export type Stats = ReturnType<typeof buildStats>;
