import { NextRequest, NextResponse } from "next/server";
import { taskCreated } from "@/lib/projects-events";
import { createTask, type TaskInput } from "@/lib/projects-db";
import { bad, cleanTask, notFound, requireProjectsUser, visibleProject } from "@/lib/projects-api";

type Ctx = { params: Promise<{ id: string }> };

/** Anyone on the project can add tasks. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const p = visibleProject(auth.user, (await params).id);
  if (!p) return notFound();
  const v = cleanTask(await req.json().catch(() => ({})));
  if ("error" in v) return bad(v.error);
  const t = createTask({ ...(v.value as TaskInput), projectId: p.id }, auth.user.id);
  taskCreated(auth.user, t);
  return NextResponse.json(t, { status: 201 });
}
