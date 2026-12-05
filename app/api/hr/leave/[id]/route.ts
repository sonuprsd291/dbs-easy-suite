import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { leave, staff } from "@/lib/hr-db";
import { bad, notFound, requireHr, tellLeave } from "@/lib/hr-api";

/** { status: "approved" | "rejected" } by a manager; { status: "cancelled" } by them (while pending) or a manager. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireHr(req);
  if ("error" in auth) return auth.error;
  const l = leave.get((await params).id);
  if (!l) return notFound();
  const e = staff.get(l.employeeId);
  const mine = !!e && e.userId === auth.user.id, manager = auth.role === "manager";
  if (!manager && !mine) return notFound();
  const { status } = await req.json().catch(() => ({}));
  if (status === "cancelled") {
    if (!manager && l.status !== "pending") return bad("Ask HR to cancel leave that's already approved");
  } else if (status === "approved" || status === "rejected") {
    if (!manager) return bad("Only HR managers can approve leave", 403);
    if (l.status !== "pending" && !(l.status === "approved" && status === "rejected")) return bad("This request was already decided");
  } else return bad("Unknown status");
  const done = leave.decide(l.id, status, auth.user.id)!;
  audit(auth.user.id, `hr.leave.${status}`, `${e?.name ?? ""} ${l.fromDate}`);
  if (status !== "cancelled" || !mine) tellLeave(done, "decided", auth.user.id);
  return NextResponse.json({ leave: done });
}
