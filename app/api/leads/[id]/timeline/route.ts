import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { visibleLead } from "@/lib/access";
import { leadFacts, leadTimeline, savedAnalysis } from "@/lib/lead-insights";

/** GET → { facts, analysis, events }: everything that happened to the lead, oldest first, and how it was handled. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!visibleLead(auth.user, id)) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  const limit = Math.min(1000, Math.max(10, Number(req.nextUrl.searchParams.get("limit")) || 400));
  return NextResponse.json({ facts: leadFacts(id), analysis: savedAnalysis(id), events: leadTimeline(id, limit) });
}
