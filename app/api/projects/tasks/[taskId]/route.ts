import { NextRequest, NextResponse, connection } from "next/server";
import { taskDeleted, taskUpdated } from "@/lib/projects-events";
import { deleteTask, getProject, canSeeProject, listActivity, listComments, updateTask } from "@/lib/projects-db";
import { assignError, bad, canEditTask, canManageProject, cleanTask, notFound, onProject, requireProjectsUser, taskRights, visibleTask } from "@/lib/projects-api";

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
  const rights = taskRights(r.user, r.task, r.project);
  return NextResponse.json({ task: r.task, comments: listComments(r.task.id), activity: listActivity({ taskId: r.task.id, limit: 100 }), canEdit: rights.edit, rights });
}

/**
 * Update a task: its creator, its assignee, the project lead or a manager. Reassigning: also its creator; moving it to
 * another project or hiding it from the client report: the lead or a manager. { projectId } moves it, null = on its own.
 */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const r = await load(req, ctx);
  if ("error" in r) return r.error;
  const rights = taskRights(r.user, r.task, r.project);
  if (!rights.edit) return bad("Only the person it's assigned to, whoever added it or the project lead can change this task", 403);
  const body = await req.json().catch(() => ({}));
  const v = cleanTask(body, true);
  if ("error" in v) return bad(v.error);
  let target = r.project;
  if (body.projectId !== undefined && (body.projectId || null) !== r.task.projectId) {
    if (!rights.manage) return bad("Only the project lead or a manager can move a task to another project", 403);
    if (body.projectId) {
      const to = getProject(String(body.projectId));
      if (!to || !canSeeProject(r.user, to)) return bad("That project isn't available");
      // The assignee would see the whole new project: only if they're on it, or the mover leads it
      const who = v.value.assigneeId !== undefined ? v.value.assigneeId : r.task.assigneeId;
      if (who && !canManageProject(r.user, to) && !onProject(who, to)) return bad("The person it's assigned to isn't on that project. Ask its lead to move it");
      v.value.projectId = to.id; target = to;
    } else v.value.projectId = null;
  }
  if (v.value.assigneeId !== undefined && v.value.assigneeId !== r.task.assigneeId) {
    if (!rights.reassign) return bad("Only whoever added the task or the project lead can reassign it", 403);
    const e = assignError(r.user, target, v.value.assigneeId);
    if (e) return bad(e);
  }
  if (v.value.clientHidden !== undefined && v.value.clientHidden !== r.task.clientHidden && !rights.manage) return bad("Only the project lead or a manager can hide a task from the client report", 403);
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
