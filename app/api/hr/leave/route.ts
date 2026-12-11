import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { hrSettings, leave, staff } from "@/lib/hr-db";
import { bad, checkLeave, requireHr, tellLeave } from "@/lib/hr-api";

/** Managers: everyone's leave (?status=) · staff: their own. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireHr(req);
  if ("error" in auth) return auth.error;
  const status = req.nextUrl.searchParams.get("status") || undefined;
  const me = staff.byUser(auth.user.id);
  const list = auth.role === "manager" ? leave.list({ status, employeeId: req.nextUrl.searchParams.get("employeeId") || undefined }) : me ? leave.list({ employeeId: me.id, status }) : [];
  const names = new Map(staff.list(true).map((e) => [e.id, e.name]));
  const types = new Map(hrSettings().leaveTypes.map((t) => [t.id, t.name]));
  return NextResponse.json({ leaves: list.map((l) => ({ ...l, name: names.get(l.employeeId) ?? "–", typeName: types.get(l.typeId) ?? "Leave" })) }, { headers: { "Cache-Control": "private, no-store" } });
}

/** Ask for leave (for yourself), or a manager records it for someone (approved straight away). */
export async function POST(req: NextRequest) {
  const auth = requireHr(req);
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  const manager = auth.role === "manager";
  const e = manager && b.employeeId ? staff.get(String(b.employeeId)) : staff.byUser(auth.user.id);
  if (!e) return bad(manager ? "Pick someone" : "You aren't set up in HR yet. Ask HR to add you.");
  const forOther = manager && e.userId !== auth.user.id;
  const r = checkLeave(b, e.id, !forOther);
  if ("error" in r) return bad(r.error);
  const l = leave.create({ ...r.value, employeeId: e.id, createdBy: auth.user.id, ...(forOther ? { status: "approved" as const, decidedBy: auth.user.id } : {}) });
  audit(auth.user.id, "hr.leave.create", `${e.name} ${l.fromDate}–${l.toDate}`);
  if (!forOther) tellLeave(l, "new", auth.user.id);
  return NextResponse.json({ leave: l });
}
