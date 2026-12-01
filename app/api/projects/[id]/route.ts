import { NextRequest, NextResponse, connection } from "next/server";
import { BILLING_KEYS } from "@/lib/billing";
import { audit } from "@/lib/audit";
import db from "@/lib/db";
import { canSeeContact } from "@/lib/access";
import { deleteProject, getStages, listActivity, listTasks, listTime, updateProject } from "@/lib/projects-db";
import { bad, canInvoice, canManageProject, cleanProject, notFound, requireProjectsUser, visibleProject } from "@/lib/projects-api";
import { projectUpdated } from "@/lib/projects-events";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const p = visibleProject(auth.user, (await params).id);
  if (!p) return notFound();
  const client = p.contactId ? db.contact.findById(p.contactId) : null;
  // Contact details only for people who can open that contact; others just see the client's name
  const full = !!client && canSeeContact(auth.user, client);
  return NextResponse.json({
    project: p,
    client: !client ? null : full
      ? { id: client.id, name: client.name, company: client.company, phone: client.phone, email: client.email, ...Object.fromEntries(BILLING_KEYS.map((k) => [k, client[k] ?? null])) }
      : { id: null, name: client.name, company: client.company, phone: null, email: null },
    canInvoice: canInvoice(auth.user), activity: listActivity({ projectId: p.id, limit: 100 }),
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
  if (v.value.contactId) {
    const c = db.contact.findById(v.value.contactId);
    if (!c || !canSeeContact(auth.user, c)) return bad("Contact not found", 404);
    v.value.clientName = c.company || c.name;
  }
  const updated = updateProject(p.id, v.value);
  audit(auth.user.id, "project.update", p.name);
  if (updated) projectUpdated(auth.user, p, updated);
  return NextResponse.json(updated);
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
