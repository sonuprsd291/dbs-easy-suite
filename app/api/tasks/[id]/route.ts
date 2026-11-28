import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { canSeeTask, isBranchManager } from "@/lib/access";
import { notify } from "@/lib/notifications";
import { requireUser } from "@/lib/auth";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const cur = db.task.findById(id);
  if (!cur || !canSeeTask(auth.user, cur)) return NextResponse.json({ error: "Task not found" }, { status: 404 });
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
  const before = db.task.findById(id);
  const updated = db.task.update(id, patch);
  if (patch.done === true && before && !before.done) db.activity.add(auth.user.id, "task", before.leadId);
  if (updated && patch.assigneeId && patch.assigneeId !== before?.assigneeId) {
    notify([patch.assigneeId], { kind: "task", title: "Task assigned to you", body: `${updated.title}${updated.leadName ? ` · ${updated.leadName}` : ""}`, url: updated.leadId ? `/crm/leads/${updated.leadId}` : "/crm/tasks" }, auth.user.id);
  }
  return NextResponse.json(updated);
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (isBranchManager(auth.user)) return NextResponse.json({ error: "Only an admin can delete this" }, { status: 403 });
  const { id } = await params;
  const cur = db.task.findById(id);
  if (!cur || !canSeeTask(auth.user, cur)) return NextResponse.json({ error: "Task not found" }, { status: 404 });
  db.task.remove(id);
  return NextResponse.json({ ok: true });
}
