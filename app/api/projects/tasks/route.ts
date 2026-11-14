import { NextRequest, NextResponse, connection } from "next/server";
import { getProject, canSeeProject, getStages, listTasks } from "@/lib/projects-db";
import { requireProjectsUser } from "@/lib/projects-api";

/** ?mine=1 — open tasks assigned to me; otherwise open tasks across every project I can see. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const mine = req.nextUrl.searchParams.get("mine") === "1";
  const cache = new Map<string, boolean>();
  const tasks = listTasks({ open: true, assigneeId: mine ? auth.user.id : undefined }).filter((t) => {
    if (!cache.has(t.projectId)) { const p = getProject(t.projectId); cache.set(t.projectId, !!p && canSeeProject(auth.user, p)); }
    return cache.get(t.projectId);
  });
  return NextResponse.json({ tasks, stages: getStages() });
}
