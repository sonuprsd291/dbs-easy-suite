import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { canSeeTask, visibleLead } from "@/lib/access";
import { notify } from "@/lib/notifications";
import { requireUser } from "@/lib/auth";

/** ?leadId= &assignee=me|<userId> &status=open|done|all */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const q = req.nextUrl.searchParams;
  const assignee = q.get("assignee");
  const status = q.get("status");
  return NextResponse.json(
    db.task.list({
      leadId: q.get("leadId") ?? undefined,
      assigneeId: assignee === "me" ? auth.user.id : assignee ?? undefined,
      status: status === "done" || status === "all" ? status : "open",
    }).filter((t) => canSeeTask(auth.user, t))
  );
}

export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 300) : "";
  if (!title) return NextResponse.json({ error: "Task title is required" }, { status: 400 });
  if (body.leadId && !visibleLead(auth.user, String(body.leadId))) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  const dueAt = typeof body.dueAt === "string" && body.dueAt && !isNaN(Date.parse(body.dueAt)) ? body.dueAt : null;
  const assigneeId = typeof body.assigneeId === "string" && db.user.findById(body.assigneeId) ? body.assigneeId : auth.user.id;
  const created = db.task.create({ leadId: body.leadId ?? null, title, dueAt, assigneeId, createdBy: auth.user.id });
  if (assigneeId !== auth.user.id) notify([assigneeId], { kind: "task", title: "Task assigned to you", body: `${title}${created.leadName ? ` · ${created.leadName}` : ""}`, url: created.leadId ? `/crm/leads/${created.leadId}` : "/crm/tasks" }, auth.user.id);
  return NextResponse.json(created, { status: 201 });
}
