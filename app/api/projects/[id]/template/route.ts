import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { templateFromProject } from "@/lib/projects-db";
import { bad, canManageProject, notFound, requireProjectsUser, visibleProject } from "@/lib/projects-api";

type Ctx = { params: Promise<{ id: string }> };

/** { name } — save this project's tasks as a template for next time. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const p = visibleProject(auth.user, (await params).id);
  if (!p) return notFound();
  if (!canManageProject(auth.user, p)) return bad("Only the project lead or a manager can save templates", 403);
  const { name } = await req.json().catch(() => ({}));
  const n = typeof name === "string" ? name.trim().slice(0, 120) : "";
  if (!n) return bad("Name the template");
  const t = templateFromProject(p.id, n);
  audit(auth.user.id, "project.template", n);
  return NextResponse.json(t, { status: 201 });
}
