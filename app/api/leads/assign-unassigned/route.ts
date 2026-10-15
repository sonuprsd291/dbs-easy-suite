import { NextRequest, NextResponse } from "next/server";
import db, { type FullLead } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { autoAssign } from "@/lib/assign";

/** Run the assignment rules over every lead that has no owner yet (oldest first). */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const open = db.stage.findManyWithLeads().flatMap((s) => s.leads as unknown as FullLead[]).filter((l) => !l.assignedTo);
  open.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  let assigned = 0;
  for (const l of open) {
    if (autoAssign(l).assignedTo) assigned++;
  }
  return NextResponse.json({ checked: open.length, assigned });
}
