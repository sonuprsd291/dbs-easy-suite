import { NextRequest, NextResponse, connection } from "next/server";
import { taskCreated } from "@/lib/projects-events";
import { canSeeTask, createTask, getProject, canSeeProject, getStages, listTasks, visibleProjectIds, type TaskInput } from "@/lib/projects-db";
import { assignError, bad, canManageProject, cleanTask, requireProjectsUser } from "@/lib/projects-api";

/** ?mine=1 — open tasks assigned to me; otherwise open tasks I can see (in projects, and on their own). */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const mine = req.nextUrl.searchParams.get("mine") === "1";
  const vis = visibleProjectIds(auth.user);
  const tasks = listTasks({ open: true, assigneeId: mine ? auth.user.id : undefined, viewer: auth.user }).filter((t) => canSeeTask(auth.user, t, vis));
  return NextResponse.json({ tasks, stages: getStages() });
}

/** A new task, in a project or on its own: { title, projectId?, assigneeId?, dueDate?, repeat?, priority?, … } */
export async function POST(req: NextRequest) {
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const v = cleanTask(body);
  if ("error" in v) return bad(v.error);
  let projectId: string | null = null;
  const p = body.projectId ? getProject(String(body.projectId)) : null;
  if (body.projectId) {
    if (!p || !canSeeProject(auth.user, p)) return bad("That project isn't available");
    projectId = p.id;
  }
  const e = assignError(auth.user, p, v.value.assigneeId);
  if (e) return bad(e);
  if (v.value.clientHidden && !(p && canManageProject(auth.user, p))) v.value.clientHidden = false;
  // On its own and nobody named: it's the creator's own task
  const value = { ...(v.value as TaskInput), projectId, assigneeId: v.value.assigneeId === undefined && !projectId ? auth.user.id : v.value.assigneeId };
  const t = createTask(value, auth.user.id);
  taskCreated(auth.user, t);
  return NextResponse.json(t, { status: 201 });
}
