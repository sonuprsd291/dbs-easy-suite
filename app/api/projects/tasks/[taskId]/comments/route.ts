import { NextRequest, NextResponse } from "next/server";
import { commentAdded } from "@/lib/projects-events";
import { addComment, deleteComment, getComment, getTask } from "@/lib/projects-db";
import { bad, canManageProject, notFound, requireProjectsUser, visibleProject } from "@/lib/projects-api";

type Ctx = { params: Promise<{ taskId: string }> };

export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const t = getTask((await params).taskId);
  const p = t ? visibleProject(auth.user, t.projectId) : null;
  if (!t || !p) return notFound();
  const { body } = await req.json().catch(() => ({}));
  const text = typeof body === "string" ? body.trim().slice(0, 5000) : "";
  if (!text) return bad("Write a comment");
  const c = addComment(t.id, auth.user.id, text);
  commentAdded(auth.user, t, text);
  return NextResponse.json(c, { status: 201 });
}

/** ?commentId= — the writer, project lead or a manager. */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const t = getTask((await params).taskId);
  const p = t ? visibleProject(auth.user, t.projectId) : null;
  const c = getComment(req.nextUrl.searchParams.get("commentId") ?? "");
  if (!t || !p || !c || c.taskId !== t.id) return notFound();
  if (c.userId !== auth.user.id && !canManageProject(auth.user, p)) return bad("You can only delete your own comments", 403);
  deleteComment(c.id);
  return NextResponse.json({ ok: true });
}
