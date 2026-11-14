import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import db from "@/lib/db";
import { deleteProject, getStages, listTasks, listTime, updateProject } from "@/lib/projects-db";
import { bad, canManageProject, cleanProject, hideMoney, isAdmin, notFound, requireProjectsUser, visibleProject } from "@/lib/projects-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const p = visibleProject(auth.user, (await params).id);
  if (!p) return notFound();
  const client = p.contactId ? db.contact.findById(p.contactId) : null;
  return NextResponse.json({
    project: hideMoney(auth.user, p), client: client ? { id: client.id, name: client.name, company: client.company, phone: client.phone, email: client.email } : null,
    tasks: listTasks({ projectId: p.id }), time: listTime(p.id), stages: getStages(), canManage: canManageProject(auth.user, p),
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const p = visibleProject(auth.user, (await params).id);
  if (!p) return notFound();
  if (!canManageProject(auth.user, p)) return bad("Only the project lead or a manager can change the project", 403);
  const v = cleanProject(await req.json().catch(() => ({})), true);
  if ("error" in v) return bad(v.error);
  if (!isAdmin(auth.user)) delete v.value.amount;
  if (v.value.contactId) { const c = db.contact.findById(v.value.contactId); if (c) v.value.clientName = c.company || c.name; }
  const updated = updateProject(p.id, v.value);
  audit(auth.user.id, "project.update", p.name);
  return NextResponse.json(updated && hideMoney(auth.user, updated));
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const p = visibleProject(auth.user, (await params).id);
  if (!p) return notFound();
  if (!canManageProject(auth.user, p)) return bad("Only the project lead or a manager can delete it", 403);
  deleteProject(p.id);
  audit(auth.user.id, "project.delete", p.name);
  return NextResponse.json({ ok: true });
}
