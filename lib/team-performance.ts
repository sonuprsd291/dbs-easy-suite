import { userHasApp } from "@/lib/apps";
import db, { getDb, toPublicUser } from "@/lib/db";
import { gameTz } from "@/lib/game";
import { HUMAN_CHAT_NOTES, HUMAN_LEAD_NOTES, IDLE_LEAD_DAYS, OPEN_LEAD_HEALTH, openLeadHealthParams, readPipelineHistory } from "@/lib/pipeline-health";

const DAY_MS = 86_400_000;

type Person = {
  id: string | null;
  name: string;
  active: boolean;
  averageReplyMinutes: number | null;
  timedReplies: number;
  untouched: number;
  overdueFollowUps: number;
  overdueTasks: number;
  idle: number;
  replies: number;
  notes: number;
  stageMoves: number;
  completedTasks: number;
  activeDays: number;
  assigned: number;
  won: number;
  lost: number;
  winRate: number | null;
  wonValue: number;
};

const statsFor = (id: string | null, name: string, active = true): Person => ({
  id, name, active, averageReplyMinutes: null, timedReplies: 0,
  untouched: 0, overdueFollowUps: 0, overdueTasks: 0, idle: 0,
  replies: 0, notes: 0, stageMoves: 0, completedTasks: 0, activeDays: 0,
  assigned: 0, won: 0, lost: 0, winRate: null, wonValue: 0,
});

type Work = { userId: string; kind: "reply" | "note" | "stage" | "task" | "other"; createdAt: string };
type Event = { actorId: string; leadId: string; kind: string; assigneeId: string | null; value: number | null; createdAt: string };

function buildReport(days: number, now: number, offsetDays = 0) {
  let tz = gameTz();
  let calendar: Intl.DateTimeFormat;
  try { calendar = new Intl.DateTimeFormat("en-CA", { timeZone: tz }); }
  catch {
    tz = "UTC";
    calendar = new Intl.DateTimeFormat("en-CA", { timeZone: tz });
  }
  const currentDay = calendar.format(now);
  const shift = (day: string, offset: number) => new Date(Date.parse(day + "T12:00:00Z") + offset * DAY_MS).toISOString().slice(0, 10);
  const today = shift(currentDay, -offsetDays);
  const firstDay = shift(today, 1 - days);
  // The prior UTC day covers the calendar boundary in the team's timezone.
  const from = new Date(Date.parse(firstDay + "T00:00:00Z") - DAY_MS).toISOString();
  const nowIso = new Date(now).toISOString();
  const periodDay = (at: string) => {
    const time = Date.parse(at.includes("T") ? at : at.replace(" ", "T") + "Z");
    if (!Number.isFinite(time) || time > now) return null;
    const day = calendar.format(time);
    return day >= firstDay && day <= today ? day : null;
  };

  const users = db.user.findAll().map(toPublicUser);
  const people = new Map<string, Person>(users.map((u) => [u.id, statsFor(u.id, u.name, u.active)]));
  const show = new Set(users.filter((u) => u.active && userHasApp(u, "crm")).map((u) => u.id));
  const unassigned = statsFor(null, "Unassigned");
  const activeDays = new Map<string, Set<string>>();
  function recordDay(userId: string, day: string) {
    let daysSeen = activeDays.get(userId);
    if (!daysSeen) activeDays.set(userId, daysSeen = new Set());
    daysSeen.add(day);
    show.add(userId);
  }

  const work = db.query<Work>(`
    SELECT userId, kind, createdAt FROM Activity WHERE kind IN ('reply', 'task') AND createdAt >= ?
    UNION ALL SELECT userId, kind, createdAt FROM (${HUMAN_LEAD_NOTES}) WHERE createdAt >= ?
    UNION ALL SELECT userId, kind, createdAt FROM (${HUMAN_CHAT_NOTES}) WHERE createdAt >= ?
    UNION ALL SELECT createdBy, 'other', createdAt FROM Task WHERE createdBy IS NOT NULL AND createdAt >= ?
  `, from, from, from, from);
  for (const event of work) {
    const person = people.get(event.userId);
    const day = periodDay(event.createdAt);
    if (!person || !day) continue;
    recordDay(event.userId, day);
    if (event.kind === "reply") person.replies++;
    if (event.kind === "note") person.notes++;
    if (event.kind === "stage") person.stageMoves++;
    if (event.kind === "task") person.completedTasks++;
  }

  // Each named human reply ends the current wait. Consecutive customer messages share
  // the same wait, and earlier chat history can start a wait before the reporting period.
  const until = new Date(Date.parse(today + "T00:00:00Z") + 2 * DAY_MS).toISOString().slice(0, 10);
  const timedReplies = db.query<{ userId: string; at: string; minutes: number }>(`
    WITH chats AS (
      SELECT DISTINCT m.conversationId
      FROM Message m JOIN User u ON u.id = m.sentBy
      WHERE m.direction = 'outbound' AND m.sentBy IS NOT NULL
        AND m.status IN ('sent', 'delivered', 'read') AND m.createdAt >= ? AND m.createdAt < ?
    ), messages AS (
      SELECT m.conversationId, m.rowid AS seq, m.sentBy, m.createdAt,
        julianday(m.createdAt) AS ts, (m.direction = 'outbound') AS humanReply
      FROM chats c JOIN Message m ON m.conversationId = c.conversationId
      WHERE m.createdAt < ? AND julianday(m.createdAt) IS NOT NULL AND (
        (m.direction = 'inbound' AND m.type NOT IN ('reaction', 'system'))
        OR (m.direction = 'outbound' AND m.status IN ('sent', 'delivered', 'read')
          AND m.sentBy IS NOT NULL AND m.sentBy NOT IN ('', 'auto', 'broadcast', 'sequence'))
      )
    ), turns AS (
      SELECT *, COALESCE(SUM(humanReply) OVER (
        PARTITION BY conversationId ORDER BY ts, seq
        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
      ), 0) AS turn FROM messages
    ), waits AS (
      SELECT *, MIN(CASE WHEN humanReply = 0 THEN ts END) OVER (PARTITION BY conversationId, turn) AS waitingSince
      FROM turns
    )
    SELECT sentBy AS userId, createdAt AS at, (ts - waitingSince) * 1440 AS minutes
    FROM waits WHERE humanReply = 1 AND waitingSince IS NOT NULL AND createdAt >= ?
  `, from.slice(0, 10), until, until, from.slice(0, 10));
  for (const reply of timedReplies) {
    const person = people.get(reply.userId);
    const day = periodDay(reply.at);
    if (!person || !day) continue;
    person.timedReplies++;
    person.averageReplyMinutes = (person.averageReplyMinutes ?? 0) + reply.minutes;
    show.add(reply.userId);
  }

  const backlog = offsetDays ? [] : db.query<{ owner: string | null; untouched: number; overdue: number; idle: number }>(`
    ${OPEN_LEAD_HEALTH}
    SELECT owner, sum(untouched) AS untouched, sum(overdue) AS overdue, sum(idle) AS idle
    FROM lead_health GROUP BY owner
  `, ...openLeadHealthParams(now));
  for (const row of backlog) {
    const person = (row.owner && people.get(row.owner)) || unassigned;
    person.untouched += row.untouched;
    person.overdueFollowUps += row.overdue;
    person.idle += row.idle;
    if (person.id) show.add(person.id);
  }

  const tasks = offsetDays ? [] : db.query<{ owner: string | null; overdue: number }>(`
    SELECT assigneeId AS owner, count(*) AS overdue FROM Task
    WHERE done = 0 AND createdBy IS NOT NULL AND (
      (length(dueAt) = 10 AND dueAt < ?) OR
      (length(dueAt) <> 10 AND julianday(dueAt) < julianday(?))
    ) GROUP BY assigneeId
  `, today, nowIso);
  for (const row of tasks) {
    const person = (row.owner && people.get(row.owner)) || unassigned;
    person.overdueTasks += row.overdue;
    if (person.id) show.add(person.id);
  }

  const events = db.query<Event>(`
    SELECT actorId, leadId, kind, assigneeId, value, createdAt
    FROM ManualLeadEvent WHERE createdAt >= ? ORDER BY createdAt DESC, id DESC
  `, from);
  const assignments = new Map<string, Set<string>>();
  const decided = new Set<string>();
  for (const event of events) {
    const day = periodDay(event.createdAt);
    if (!day) continue;
    const actor = people.get(event.actorId);
    if (actor) recordDay(event.actorId, day);
    if (event.kind === "assigned" && event.assigneeId && people.has(event.assigneeId)) {
      let received = assignments.get(event.assigneeId);
      if (!received) assignments.set(event.assigneeId, received = new Set());
      received.add(event.leadId);
      show.add(event.assigneeId);
    }
    if (!["won", "lost", "reopened"].includes(event.kind) || decided.has(event.leadId)) continue;
    decided.add(event.leadId);
    if (!actor) continue;
    if (event.kind === "won") {
      actor.won++;
      actor.wonValue += event.value ?? 0;
    } else if (event.kind === "lost") {
      actor.lost++;
    }
  }

  const rows = [...show].map((id) => {
    const row = people.get(id)!;
    row.activeDays = activeDays.get(id)?.size ?? 0;
    row.assigned = assignments.get(id)?.size ?? 0;
    if (row.timedReplies) row.averageReplyMinutes = (row.averageReplyMinutes ?? 0) / row.timedReplies;
    if (row.won + row.lost) row.winRate = row.won / (row.won + row.lost);
    return row;
  }).sort((a, b) => a.name.localeCompare(b.name));
  return {
    rows, firstDay, today, tz, idleDays: IDLE_LEAD_DAYS, unassigned,
    trackingStartedAt: db.settings.get("performance.startedAt"),
  };
}

/** All four views are read from the same snapshot of the workspace database. */
export function buildTeamPerformance(days: number, now = Date.now()) {
  return getDb().transaction(() => {
    const current = buildReport(days, now);
    const previous = buildReport(days, now, days);
    const history = readPipelineHistory();
    const dates = Object.keys(history).filter((day) => day < current.today).sort();
    const baselineDay = dates.filter((day) => day <= current.firstDay).at(-1) ?? dates[0];
    return {
      ...current,
      previous: { firstDay: previous.firstDay, today: previous.today, rows: previous.rows },
      backlogBaseline: baselineDay ? { day: baselineDay, counts: history[baselineDay] } : null,
    };
  })();
}

export type TeamPerformanceReport = ReturnType<typeof buildTeamPerformance>;
