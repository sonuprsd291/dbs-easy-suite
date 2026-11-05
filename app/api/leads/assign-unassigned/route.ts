import { NextRequest, NextResponse } from "next/server";
import db, { type FullLead } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { autoAssign } from "@/lib/assign";
import { notify } from "@/lib/notifications";

/** Run the assignment rules over every open lead that has no owner yet (oldest first). Won and lost leads are left alone. */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const open = db.stage.findManyWithLeads()
    .filter((s) => s.type !== "won" && s.type !== "lost")
    .flatMap((s) => s.leads as unknown as FullLead[])
    .filter((l) => !l.assignedTo);
  open.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  let assigned = 0;
  const per = new Map<string, number>();
  for (const l of open) {
    const to = autoAssign(l).assignedTo;
    if (to) { assigned++; per.set(to, (per.get(to) ?? 0) + 1); }
  }
  // One summary per person, not one alert per lead
  for (const [uid, n] of per) {
    await notify([uid], { kind: "assigned", title: `${n} lead${n === 1 ? "" : "s"} assigned to you`, body: "Open your pipeline to see them", url: "/" });
  }
  return NextResponse.json({ checked: open.length, assigned });
}
