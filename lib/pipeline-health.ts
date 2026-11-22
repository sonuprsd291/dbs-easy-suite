import db from "@/lib/db";

const DAY_MS = 86_400_000;
export const IDLE_LEAD_DAYS = 7;
export const PIPELINE_HEALTH_HISTORY = "pipeline.health.history";

// These notes come from authenticated lead actions. Automation notes have no user ID.
export const HUMAN_LEAD_NOTES = `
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

export const HUMAN_CHAT_NOTES = `
  SELECT c.leadId, m.sentBy AS userId, m.createdAt, 'note' AS kind
  FROM Message m JOIN Conversation c ON c.id = m.conversationId
  WHERE m.direction = 'note' AND m.sentBy IS NOT NULL
`;

/** Shared by the report and the admin alert so the same leads qualify in both places. */
export const OPEN_LEAD_HEALTH = `
  WITH open_leads AS (
    SELECT l.id, l.name, l.assignedTo, l.nextFollowUpAt, l.createdAt
    FROM Lead l JOIN Stage s ON s.id = l.stageId WHERE s.type NOT IN ('won', 'lost')
  ), touches AS (
    SELECT a.leadId, a.createdAt FROM open_leads l JOIN Activity a ON a.leadId = l.id WHERE a.kind IN ('reply', 'task')
    UNION ALL SELECT n.leadId, n.createdAt FROM open_leads l JOIN (${HUMAN_LEAD_NOTES}) n ON n.leadId = l.id
    UNION ALL SELECT n.leadId, n.createdAt FROM open_leads l JOIN (${HUMAN_CHAT_NOTES}) n ON n.leadId = l.id
  ), last_touch AS (
    SELECT leadId, max(julianday(createdAt)) AS lastAt FROM touches GROUP BY leadId
  ), lead_health AS (
    SELECT l.id, l.name, l.assignedTo AS owner, l.nextFollowUpAt,
      COALESCE(t.lastAt, julianday(l.createdAt)) AS idleSince,
      t.lastAt IS NULL AS untouched,
      CASE WHEN julianday(l.nextFollowUpAt) < julianday(?) THEN 1 ELSE 0 END AS overdue,
      CASE WHEN COALESCE(t.lastAt, julianday(l.createdAt)) <= julianday(?) THEN 1 ELSE 0 END AS idle
    FROM open_leads l LEFT JOIN last_touch t ON t.leadId = l.id
  )
`;

export const openLeadHealthParams = (now: number) => [
  new Date(now).toISOString(),
  new Date(now - IDLE_LEAD_DAYS * DAY_MS).toISOString(),
];

type PipelineCounts = { overdue: number; idle: number; untouched: number };

export function readPipelineHistory(): Record<string, PipelineCounts> {
  return JSON.parse(db.settings.get(PIPELINE_HEALTH_HISTORY) ?? "{}") as Record<string, PipelineCounts>;
}
