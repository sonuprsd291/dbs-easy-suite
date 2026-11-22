import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import db from "@/lib/db";
import { canSeeContact } from "@/lib/access";
import { createProject, listProjects, getTemplate } from "@/lib/projects-db";
import { bad, cleanProject, requireProjectsUser } from "@/lib/projects-api";
import { projectCreated } from "@/lib/projects-events";

/** ?status=open|all|active|… &q= &contactId= */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const q = req.nextUrl.searchParams;
  return NextResponse.json({ projects: listProjects(auth.user, { status: q.get("status") ?? "open", q: q.get("q") ?? undefined, contactId: q.get("contactId") ?? undefined }) });
}

/** Anyone in Projects can start a project; they lead it unless they pick someone else. { …fields, templateId? } */
export async function POST(req: NextRequest) {
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const v = cleanProject(body);
  if ("error" in v) return bad(v.error);
  if (body.templateId && !getTemplate(String(body.templateId))) return bad("That template no longer exists");
  // Client name follows the contact when one is picked
  if (v.value.contactId) {
    const c = db.contact.findById(v.value.contactId);
    if (!c || !canSeeContact(auth.user, c)) return bad("Contact not found", 404);
    v.value.clientName = c.company || c.name;
  }
  const p = createProject(v.value as Parameters<typeof createProject>[0], auth.user.id, body.templateId ? String(body.templateId) : null);
  audit(auth.user.id, "project.create", p.name);
  projectCreated(auth.user, p);
  return NextResponse.json(p, { status: 201 });
}
