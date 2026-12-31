import { NextRequest, NextResponse } from "next/server";
import { requireWa } from "@/lib/wa-marketing";
import { overview, periodOf } from "@/lib/wa-overview";

/** ?days=7|30|90 */
export async function GET(req: NextRequest) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  return NextResponse.json(overview(g.user, periodOf(req.nextUrl.searchParams.get("days"))));
}
