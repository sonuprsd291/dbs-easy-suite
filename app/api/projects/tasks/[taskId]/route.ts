import { NextRequest, NextResponse, connection } from "next/server";
import { notify } from "@/lib/notifications";
import { deleteTask, getTask, listComments, updateTask } from "@/lib/projects-db";
import { bad, canManageProject, cleanTask, notFound, requireProjectsUser, visibleProject } from "@/lib/projects-api";

type Ctx = { params: Promise<{ taskId: string }> };

async function load(req: NextRequest, ctx: Ctx) {
  const auth = requireProjectsUser(req);
  if ("error" in auth) return { error: auth.error };
  const t = getTask((await ctx.params).taskId);
  const p = t ? visibleProject(auth.user, t.projectId) : null;
  if (!t || !p) return { error: notFound() };
  return { user: auth.user, task: t, project: p };
}

export async function GET(req: NextRequest, ctx: Ctx) {
  await connection();
  const r = await load(req, ctx);
  if ("error" in r) return r.error;
  return NextResponse.json({ task: r.task, comments: listComments(r.task.id) });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const r = await load(req, ctx);
  if ("error" in r) return r.error;
  const v = cleanTask(await req.json().catch(() => ({})), true);
  if ("error" in v) return bad(v.error);
  const res = updateTask(r.task.id, v.value, r.user.id);
  if (!res) return notFound();
  const to = res.task.assigneeId;
  if (to && to !== r.task.assigneeId && to !== r.user.id) {
    notify([to], { kind: "task", title: "Task assigned to you", body: `${res.task.title} · ${r.project.name}`, url: `/projects/p/${r.project.id}?task=${res.task.id}` }, r.user.id);
  }
  return NextResponse.json(res);
}

/** The task's creator, its assignee, the project lead or a manager can delete it. */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const r = await load(req, ctx);
  if ("error" in r) return r.error;
  if (!(canManageProject(r.user, r.project) || r.task.createdBy === r.user.id || r.task.assigneeId === r.user.id)) return bad("You can't delete this task", 403);
  deleteTask(r.task.id);
  return NextResponse.json({ ok: true });
}
