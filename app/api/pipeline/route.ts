import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import db from "@/lib/db";
import { canSeeLead } from "@/lib/access";
import { featureOn } from "@/lib/features";

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  // Slim payload: leave out empty fields and the long tracking blobs the board never shows
  const DROP = new Set(["userAgent", "clientIp", "referrer", "fbc", "fbp", "gaClientId", "gaSessionId", "pixelEventId", ...(featureOn("multiOwner") ? [] : ["coOwners"])]);
  const slim = (l: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(l).filter(([k, v]) => v !== null && v !== "" && !DROP.has(k)));
  const stages = db.stage.findManyWithLeads().map((s) => ({ ...s, leads: s.leads.filter((l) => canSeeLead(auth.user, l)).map((l) => slim(l as unknown as Record<string, unknown>)) }));
  return NextResponse.json(stages);
}
