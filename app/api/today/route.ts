import { seesAllLeads } from "@/lib/access";
import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canSeeLead, canSeeTask } from "@/lib/access";
import { IDLE_LEAD_DAYS, OPEN_LEAD_HEALTH, openLeadHealthParams } from "@/lib/pipeline-health";

/** What needs attention now: follow-ups due, tasks due, unread chats, untouched new leads. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const u = auth.user;
  const endOfToday = new Date(); endOfToday.setHours(23, 59, 59, 999);
  const tz = Number(req.nextUrl.searchParams.get("tz"));
  // Client sends its timezone offset (minutes ahead of UTC) so "today" is the user's today
  const end = Number.isFinite(tz) && Math.abs(tz) <= 840
    ? new Date(Math.floor((Date.now() + tz * 60000) / 864e5) * 864e5 + 864e5 - 1 - tz * 60000)
    : endOfToday;
  const stages = db.stage.findManyWithLeads();
  const closed = new Set(stages.filter((s) => s.type === "won" || s.type === "lost").map((s) => s.id));
  const stageName = new Map(stages.map((s) => [s.id, s.name]));
  const mine = stages.flatMap((s) => s.leads).filter((l) => canSeeLead(u, l) && !closed.has(l.stageId));
  const slim = (l: (typeof mine)[number]) => ({ id: l.id, name: l.name, phone: l.phone, company: l.company, stage: stageName.get(l.stageId) ?? "", nextFollowUpAt: (l as { nextFollowUpAt?: string | null }).nextFollowUpAt ?? null, createdAt: l.createdAt, assignedTo: l.assignedTo });
  const followUps = mine.filter((l) => { const f = (l as { nextFollowUpAt?: string | null }).nextFollowUpAt; return f && Date.parse(f) <= end.getTime(); })
    .sort((a, b) => String((a as { nextFollowUpAt?: string }).nextFollowUpAt).localeCompare(String((b as { nextFollowUpAt?: string }).nextFollowUpAt))).map(slim);
  const tasks = db.task.list({ status: "open" }).filter((t) => t.dueAt && Date.parse(t.dueAt) <= end.getTime() && canSeeTask(u, t) && (seesAllLeads(u) ? t.assigneeId === u.id || !t.assigneeId : true));
  const untouched = mine.filter((l) => !(l as { firstResponseAt?: string | null }).firstResponseAt && Date.now() - Date.parse(l.createdAt) < 7 * 864e5).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20).map(slim);
  const unread = db.conversation.findMany().filter((c) => c.unread > 0 && canSeeLead(u, c.lead)).map((c) => ({ id: c.id, name: c.name || c.phone, lastMsg: c.lastMsg, lastMsgAt: c.lastMsgAt, leadId: c.leadId }));
  // Open leads with no call, reply, task or note for a week (same rule as the pipeline alerts)
  const health = new Map(db.query<{ id: string; idleSince: number }>(`${OPEN_LEAD_HEALTH} SELECT id, idleSince FROM lead_health WHERE idle = 1`, ...openLeadHealthParams(Date.now()))
    .map((h) => [h.id, h.idleSince]));
  const toIso = (julian: number) => new Date((julian - 2440587.5) * 864e5).toISOString();
  const allIdle = mine.filter((l) => health.has(l.id) && (seesAllLeads(u) ? l.assignedTo === u.id || !l.assignedTo : true))
    .map((l) => ({ ...slim(l), idleSince: toIso(health.get(l.id)!) }))
    .sort((a, b) => a.idleSince.localeCompare(b.idleSince));
  const idle = allIdle.slice(0, 20);
  const unassigned = seesAllLeads(u) ? stages.flatMap((s) => s.leads).filter((l) => !l.assignedTo && !closed.has(l.stageId)).length : 0;
  return NextResponse.json({ followUps, tasks, untouched, unread, unassigned, idle, idleTotal: allIdle.length, idleDays: IDLE_LEAD_DAYS });
}
