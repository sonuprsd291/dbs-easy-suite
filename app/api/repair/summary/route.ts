import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { repairDb } from "@/lib/packs/repair/db";
import { canSeeJob, repairRole } from "@/lib/packs/repair/access";
import { repairSettings } from "@/lib/packs/repair/settings";
import { openStatuses as openOf } from "@/lib/packs/repair/shared";

/** Counts for the Home card and the jobs page header, limited to what this person can see. */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const u = auth.user, role = repairRole(u);
  const open = repairDb.list({ status: openOf(repairSettings().statuses), technicianId: role === "technician" ? u.id : undefined }).filter((j) => canSeeJob(u, j));
  const now = Date.now();
  const byStatus: Record<string, number> = {};
  for (const j of open) byStatus[j.status] = (byStatus[j.status] ?? 0) + 1;
  return NextResponse.json({
    role, open: open.length, byStatus,
    overdue: open.filter((j) => j.status !== "ready" && j.status !== "paid" && j.promisedAt && Date.parse(j.promisedAt) < now).length,
    unassigned: open.filter((j) => !j.technicianId).length,
    mine: open.filter((j) => j.technicianId === u.id).length,
  });
}
