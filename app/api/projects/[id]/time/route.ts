import { NextRequest, NextResponse } from "next/server";
import { timeLogged } from "@/lib/projects-events";
import { addTime, dayKey, deleteTime, getTask, getTime } from "@/lib/projects-db";
import { bad, canManageProject, isRealDate, notFound, requireProjectsUser, visibleProject } from "@/lib/projects-api";

type Ctx = { params: Promise<{ id: string }> };

/** { minutes, date?, taskId?, note? } — log time against the project (optionally a task). */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const p = visibleProject(auth.user, (await params).id);
  if (!p) return notFound();
  const b = await req.json().catch(() => ({}));
  const minutes = Math.round(Number(b.minutes));
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 24 * 60) return bad("Enter between 1 minute and 24 hours");
  if (b.date && !isRealDate(b.date)) return bad("Pick a valid date");
  const date = b.date ? (b.date as string) : dayKey(); // today in team time, not UTC
  if (b.taskId) { const t = getTask(String(b.taskId)); if (!t || t.projectId !== p.id) return bad("That task isn't in this project"); }
  const log = addTime({ projectId: p.id, taskId: b.taskId ? String(b.taskId) : null, userId: auth.user.id, minutes, date,
    note: typeof b.note === "string" ? b.note.trim().slice(0, 300) || null : null });
  timeLogged(auth.user, p.id, log.taskId, minutes);
  return NextResponse.json(log, { status: 201 });
}

/** ?timeId= — your own entries (or any, for the lead/manager). */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const p = visibleProject(auth.user, (await params).id);
  const log = getTime(req.nextUrl.searchParams.get("timeId") ?? "");
  if (!p || !log || log.projectId !== p.id) return notFound();
  if (log.userId !== auth.user.id && !canManageProject(auth.user, p)) return bad("You can only remove your own time", 403);
  deleteTime(log.id);
  return NextResponse.json({ ok: true });
}
