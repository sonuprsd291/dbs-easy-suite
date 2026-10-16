import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canSeeLead } from "@/lib/access";
import { toCsv } from "@/lib/csv";
import { audit } from "@/lib/audit";

/** CSV of every lead the signed-in user may see (admins: all; members: their own). */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const stages = db.stage.findManyWithLeads();
  const stageName = new Map(stages.map((s) => [s.id, s.name]));
  const people = new Map(db.user.findAll().map((u) => [u.id, u.name]));
  const custom = db.customField.findAll();
  const leads = stages.flatMap((s) => s.leads).filter((l) => canSeeLead(auth.user, l)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const head = ["Name", "Company", "Phone", "Email", "Value", "Stage", "Owner", "Source", "Next follow-up", "Lost reason", "UTM source", "UTM medium", "UTM campaign", "UTM content", "UTM term", "Created", ...custom.map((f) => f.label)];
  const rows: unknown[][] = [head];
  for (const l of leads) {
    const x = l as unknown as Record<string, string | null>;
    let cf: Record<string, string> = {};
    try { cf = x.custom ? JSON.parse(x.custom) : {}; } catch { cf = {}; }
    rows.push([l.name, l.company, l.phone, l.email, l.value, stageName.get(l.stageId) ?? "", l.assignedTo ? people.get(l.assignedTo) ?? "" : "", l.source,
      x.nextFollowUpAt, x.lostReason, l.utmSource, l.utmMedium, l.utmCampaign, l.utmContent, l.utmTerm, l.createdAt, ...custom.map((f) => cf[f.key] ?? "")]);
  }
  audit(auth.user.id, "leads.export", `${leads.length} leads`);
  return new NextResponse(toCsv(rows), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" },
  });
}
