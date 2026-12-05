import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { advances, leave, payroll, staff } from "@/lib/hr-db";
import { bad, cleanEmployee, notFound, requireHr } from "@/lib/hr-api";

type Ctx = { params: Promise<{ id: string }> };

/** Their profile, leave balances, advances and payslips (managers). */
export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const e = staff.get((await params).id);
  if (!e) return notFound();
  return NextResponse.json({
    employee: e, balances: leave.balances(e.id), leaves: leave.list({ employeeId: e.id }).slice(0, 20), advances: advances.list(e.id),
    payslips: payroll.slipsFor(e.id).slice(0, 12).map((p) => ({ id: p.id, month: p.month, net: p.net, status: p.status })),
  }, { headers: { "Cache-Control": "private, no-store" } });
}

/** Change details; { newLink: true } makes a fresh punch link (the old one stops working). */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const e = staff.get((await params).id);
  if (!e) return notFound();
  const b = await req.json().catch(() => ({}));
  if (b.newLink) { audit(auth.user.id, "hr.staff.link", e.name); return NextResponse.json({ employee: staff.newToken(e.id) }); }
  const v = cleanEmployee(b, true);
  if ("error" in v) return bad(v.error);
  if (v.value.userId && v.value.userId !== e.userId && staff.byUser(v.value.userId)) return bad("That team member is already linked to someone in HR");
  if (v.value.status === "left" && !v.value.leftOn && !e.leftOn) v.value.leftOn = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  if (v.value.status === "active") v.value.leftOn = null;
  const out = staff.update(e.id, v.value)!;
  audit(auth.user.id, "hr.staff.update", out.name);
  return NextResponse.json({ employee: out });
}

/** Delete someone added by mistake; anyone with payroll is marked as left instead. */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const e = staff.get((await params).id);
  if (!e) return notFound();
  if (staff.hasPayroll(e.id)) return bad("They have payslips, so mark them as left instead of deleting");
  staff.remove(e.id);
  audit(auth.user.id, "hr.staff.delete", e.name);
  return NextResponse.json({ ok: true });
}
