import { NextRequest, NextResponse, connection } from "next/server";
import { taskDeleted, taskUpdated } from "@/lib/projects-events";
import { deleteTask, getProject, canSeeProject, listActivity, listComments, updateTask } from "@/lib/projects-db";
import { bad, canEditTask, cleanTask, notFound, requireProjectsUser, visibleTask } from "@/lib/projects-api";

type Ctx = { params: Promise<{ taskId: string }> };

async function load(req: NextRequest, ctx: Ctx) {
  const auth = requireProjectsUser(req);
  if ("error" in auth) return { error: auth.error };
  const v = visibleTask(auth.user, (await ctx.params).taskId);
  if (!v) return { error: notFound() };
  return { user: auth.user, ...v };
}

export async function GET(req: NextRequest, ctx: Ctx) {
  await connection();
  const r = await load(req, ctx);
  if ("error" in r) return r.error;
  return NextResponse.json({ task: r.task, comments: listComments(r.task.id), activity: listActivity({ taskId: r.task.id, limit: 100 }), canEdit: canEditTask(r.user, r.task, r.project) });
}

/** Anyone who can see the task can update it. { projectId } moves it into another project, or null for a task on its own. */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const r = await load(req, ctx);
  if ("error" in r) return r.error;
  const body = await req.json().catch(() => ({}));
  const v = cleanTask(body, true);
  if ("error" in v) return bad(v.error);
  if (body.projectId !== undefined) {
    if (body.projectId) {
      const to = getProject(String(body.projectId));
      if (!to || !canSeeProject(r.user, to)) return bad("That project isn't available");
      v.value.projectId = to.id;
    } else v.value.projectId = null;
  }
  const res = updateTask(r.task.id, v.value, r.user.id);
  if (!res) return notFound();
  taskUpdated(r.user, r.task, res.task, res.next);
  return NextResponse.json(res);
}

/** The task's creator, its assignee, the project lead or a manager can delete it. */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const r = await load(req, ctx);
  if ("error" in r) return r.error;
  if (!canEditTask(r.user, r.task, r.project)) return bad("You can't delete this task", 403);
  deleteTask(r.task.id);
  taskDeleted(r.user, r.task);
  return NextResponse.json({ ok: true });
}
