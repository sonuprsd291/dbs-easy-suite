import { seesAllLeads } from "@/lib/access";
import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canSeeLead, canSeeTask } from "@/lib/access";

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
  const unassigned = seesAllLeads(u) ? stages.flatMap((s) => s.leads).filter((l) => !l.assignedTo && !closed.has(l.stageId)).length : 0;
  return NextResponse.json({ followUps, tasks, untouched, unread, unassigned });
}
