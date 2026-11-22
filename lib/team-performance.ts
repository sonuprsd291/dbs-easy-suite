import { userHasApp } from "@/lib/apps";
import db, { getDb, toPublicUser } from "@/lib/db";
import { gameTz } from "@/lib/game";

const DAY_MS = 86_400_000;
const IDLE_DAYS = 7;

type Person = {
  id: string | null;
  name: string;
  active: boolean;
  averageFirstReplyMinutes: number | null;
  firstReplies: number;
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
  id, name, active, averageFirstReplyMinutes: null, firstReplies: 0,
  untouched: 0, overdueFollowUps: 0, overdueTasks: 0, idle: 0,
  replies: 0, notes: 0, stageMoves: 0, completedTasks: 0, activeDays: 0,
  assigned: 0, won: 0, lost: 0, winRate: null, wonValue: 0,
});

type Work = { userId: string; kind: "reply" | "note" | "stage" | "task" | "other"; createdAt: string };
type Event = { actorId: string; leadId: string; kind: string; assigneeId: string | null; value: number | null; createdAt: string };

// These notes come from authenticated lead actions. Automation notes have no user ID.
const HUMAN_LEAD_NOTES = `
  SELECT leadId, userId, createdAt,
    CASE
      WHEN kind = 'system' AND body LIKE 'Moved from % to %' THEN 'stage'
      WHEN kind = 'comment' AND body NOT LIKE 'Emailed % — “%' THEN 'note'
      ELSE 'other'
    END AS kind
  FROM LeadNote
  WHERE userId IS NOT NULL AND (
    kind = 'comment' OR (kind = 'system' AND (
      body LIKE 'Moved from % to %' OR body LIKE 'Follow-up set for %' OR body = 'Follow-up cleared'
    ))
  )
`;

const HUMAN_CHAT_NOTES = `
  SELECT c.leadId, m.sentBy AS userId, m.createdAt, 'note' AS kind
  FROM Message m JOIN Conversation c ON c.id = m.conversationId
  WHERE m.direction = 'note' AND m.sentBy IS NOT NULL
`;

function buildReport(days: number, now: number) {
  let tz = gameTz();
  let calendar: Intl.DateTimeFormat;
  try { calendar = new Intl.DateTimeFormat("en-CA", { timeZone: tz }); }
  catch {
    tz = "UTC";
    calendar = new Intl.DateTimeFormat("en-CA", { timeZone: tz });
  }
  const today = calendar.format(now);
  const firstDay = new Date(Date.parse(today + "T12:00:00Z") - (days - 1) * DAY_MS).toISOString().slice(0, 10);
  // The prior UTC day covers the calendar boundary in the team's timezone.
  const from = new Date(Date.parse(firstDay + "T00:00:00Z") - DAY_MS).toISOString();
  const nowIso = new Date(now).toISOString();
  const periodDay = (at: string) => {
    const time = Date.parse(at.includes("T") ? at : at.replace(" ", "T") + "Z");
    if (!Number.isFinite(time) || time > now) return null;
    const day = calendar.format(time);
    return day >= firstDay ? day : null;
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

  const firstReplies = db.query<{ userId: string; at: string; minutes: number }>(`
    WITH first AS (
      SELECT a.userId, a.leadId, a.createdAt, row_number() OVER (PARTITION BY a.leadId ORDER BY a.createdAt, a.id) AS rank
      FROM Activity a WHERE a.kind = 'reply' AND a.leadId IS NOT NULL
    )
    SELECT f.userId, f.createdAt AS at, (julianday(f.createdAt) - julianday(l.createdAt)) * 1440 AS minutes
    FROM first f JOIN Lead l ON l.id = f.leadId
    WHERE f.rank = 1 AND f.createdAt >= ? AND julianday(f.createdAt) >= julianday(l.createdAt)
  `, from);
  for (const reply of firstReplies) {
    const person = people.get(reply.userId);
    if (!person || !periodDay(reply.at)) continue;
    person.firstReplies++;
    person.averageFirstReplyMinutes = (person.averageFirstReplyMinutes ?? 0) + reply.minutes;
    show.add(reply.userId);
  }

  const backlog = db.query<{ owner: string | null; untouched: number; overdue: number; idle: number }>(`
    WITH touches AS (
      SELECT leadId, createdAt FROM Activity WHERE kind IN ('reply', 'task') AND leadId IS NOT NULL
      UNION ALL SELECT leadId, createdAt FROM (${HUMAN_LEAD_NOTES})
      UNION ALL SELECT leadId, createdAt FROM (${HUMAN_CHAT_NOTES})
    ), last_touch AS (
      SELECT leadId, max(julianday(createdAt)) AS lastAt FROM touches GROUP BY leadId
    )
    SELECT l.assignedTo AS owner, sum(t.lastAt IS NULL) AS untouched,
      sum(CASE WHEN julianday(l.nextFollowUpAt) < julianday(?) THEN 1 ELSE 0 END) AS overdue,
      sum(CASE WHEN coalesce(t.lastAt, julianday(l.createdAt)) <= julianday(?) THEN 1 ELSE 0 END) AS idle
    FROM Lead l JOIN Stage s ON s.id = l.stageId LEFT JOIN last_touch t ON t.leadId = l.id
    WHERE s.type NOT IN ('won', 'lost') GROUP BY l.assignedTo
  `, nowIso, new Date(now - IDLE_DAYS * DAY_MS).toISOString());
  for (const row of backlog) {
    const person = (row.owner && people.get(row.owner)) || unassigned;
    person.untouched += row.untouched;
    person.overdueFollowUps += row.overdue;
    person.idle += row.idle;
    if (person.id) show.add(person.id);
  }

  const tasks = db.query<{ owner: string | null; overdue: number }>(`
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
    if (row.firstReplies) row.averageFirstReplyMinutes = (row.averageFirstReplyMinutes ?? 0) / row.firstReplies;
    if (row.won + row.lost) row.winRate = row.won / (row.won + row.lost);
    return row;
  }).sort((a, b) => a.name.localeCompare(b.name));
  return {
    rows, firstDay, today, tz, idleDays: IDLE_DAYS, unassigned,
    trackingStartedAt: db.settings.get("performance.startedAt"),
  };
}

/** All four views are read from the same snapshot of the workspace database. */
export function buildTeamPerformance(days: number, now = Date.now()) {
  return getDb().transaction(() => buildReport(days, now))();
}

export type TeamPerformanceReport = ReturnType<typeof buildTeamPerformance>;
