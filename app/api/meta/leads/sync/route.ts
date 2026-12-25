import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { syncMissedLeads } from "@/lib/meta-leads";
import { leadLog } from "@/lib/meta-lead-log";
import { audit } from "@/lib/audit";

/** The last Instant Form leads Meta sent and what happened to each */
export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(leadLog(), { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  try {
    const r = await syncMissedLeads(Number(body.days) || 7, typeof body.from === "string" ? body.from : undefined, true); // manual fetch also brings back leads deleted in the CRM
    audit(auth.user.id, "meta.sync", `${r.created} new of ${r.checked} checked`);
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sync failed" }, { status: 502 });
  }
}
