import { NextRequest, NextResponse } from "next/server";
import { requireWa } from "@/lib/wa-marketing";
import { analytics } from "@/lib/wa-analytics";
import { periodOf } from "@/lib/wa-overview";

/** ?days=7|30|90 */
export async function GET(req: NextRequest) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  return NextResponse.json(analytics(g.user, periodOf(req.nextUrl.searchParams.get("days"))));
}
