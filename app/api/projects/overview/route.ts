import { NextRequest, NextResponse, connection } from "next/server";
import { overview } from "@/lib/projects-db";
import { hideMoney, isAdmin, requireProjectsUser } from "@/lib/projects-api";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const o = overview(auth.user);
  const money = isAdmin(auth.user);
  return NextResponse.json({ ...o, retainerMonthly: money ? o.retainerMonthly : null, projects: o.projects.map((p) => hideMoney(auth.user, p)) }, { headers: { "Cache-Control": "private, no-store" } });
}
