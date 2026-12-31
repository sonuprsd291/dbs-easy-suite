import { NextRequest, NextResponse } from "next/server";
import { requireWa } from "@/lib/wa-marketing";
import { overview, PERIODS } from "@/lib/wa-overview";

/** ?days=7|30|90 */
export async function GET(req: NextRequest) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const days = Number(req.nextUrl.searchParams.get("days"));
  return NextResponse.json(overview(g.user, PERIODS.includes(days) ? days : 30));
}
