import { NextRequest, NextResponse, connection } from "next/server";
import { requireProjectsUser } from "@/lib/projects-api";
import { seesAllProjects } from "@/lib/projects-db";
import { workload } from "@/lib/projects-agency";

/** Team workload: managers and admins see everyone, others just themselves. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ team: workload(auth.user), all: seesAllProjects(auth.user) }, { headers: { "Cache-Control": "private, no-store" } });
}
