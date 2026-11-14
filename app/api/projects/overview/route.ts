import { NextRequest, NextResponse, connection } from "next/server";
import { overview } from "@/lib/projects-db";
import { requireProjectsUser } from "@/lib/projects-api";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(overview(auth.user), { headers: { "Cache-Control": "private, no-store" } });
}
