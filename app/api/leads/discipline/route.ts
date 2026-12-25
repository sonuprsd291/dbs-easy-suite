import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { followUpDiscipline, scoredLeads } from "@/lib/lead-insights";

/** GET → follow-up discipline per owner (overdue, waiting for our reply, gone quiet) and the hottest leads by AI score. */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ ...followUpDiscipline(auth.user), hot: scoredLeads(auth.user, 10) });
}
