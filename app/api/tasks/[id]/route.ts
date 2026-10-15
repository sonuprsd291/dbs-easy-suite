import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!db.task.findById(id)) return NextResponse.json({ error: "Task not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const patch: Parameters<typeof db.task.update>[1] = {};
  if (body.title !== undefined) {
    const t = typeof body.title === "string" ? body.title.trim().slice(0, 300) : "";
    if (!t) return NextResponse.json({ error: "Task title is required" }, { status: 400 });
    patch.title = t;
  }
  if (body.dueAt !== undefined) {
    if (body.dueAt && isNaN(Date.parse(body.dueAt))) return NextResponse.json({ error: "Invalid due date" }, { status: 400 });
    patch.dueAt = body.dueAt || null;
  }
  if (body.assigneeId !== undefined) {
    if (body.assigneeId && !db.user.findById(body.assigneeId)) return NextResponse.json({ error: "Unknown teammate" }, { status: 400 });
    patch.assigneeId = body.assigneeId || null;
  }
  if (typeof body.done === "boolean") patch.done = body.done;
  return NextResponse.json(db.task.update(id, patch));
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  db.task.remove(id);
  return NextResponse.json({ ok: true });
}
