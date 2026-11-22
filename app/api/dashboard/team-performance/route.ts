import { NextRequest, NextResponse, connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { buildTeamPerformance } from "@/lib/team-performance";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const days = req.nextUrl.searchParams.get("days") ?? "30";
  if (days !== "7" && days !== "30" && days !== "90") {
    return NextResponse.json({ error: "Choose a 7, 30 or 90 day period" }, { status: 400 });
  }
  return NextResponse.json(buildTeamPerformance(Number(days)), { headers: { "Cache-Control": "private, no-store" } });
}
