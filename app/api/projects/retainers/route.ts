import { NextRequest, NextResponse, connection } from "next/server";
import { requireProjectsUser } from "@/lib/projects-api";
import { dayKey } from "@/lib/projects-db";
import { retainerGrid } from "@/lib/projects-agency";
import { isMonth } from "@/lib/projects-report";

/** ?month=yyyy-mm (default this month): client × service grid of the month's tasks, for projects this person can see. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const q = req.nextUrl.searchParams.get("month");
  const month = isMonth(q) ? q : dayKey().slice(0, 7);
  return NextResponse.json({ month, ...retainerGrid(auth.user, month) }, { headers: { "Cache-Control": "private, no-store" } });
}
