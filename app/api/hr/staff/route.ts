import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { staff } from "@/lib/hr-db";
import { dayBoard } from "@/lib/hr-views";
import { bad, cleanEmployee, requireHr } from "@/lib/hr-api";
import { monthlyGross } from "@/lib/hr-pay";

/** Everyone in HR with today's state and monthly salary (managers). */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const board = new Map(dayBoard().rows.map((r) => [r.id, r.state]));
  return NextResponse.json({ staff: staff.list(true).map((e) => ({
    id: e.id, code: e.code, name: e.name, phone: e.phone, designation: e.designation, department: e.department, status: e.status,
    joinedOn: e.joinedOn, monthly: monthlyGross(e.salary), today: board.get(e.id) ?? null, userId: e.userId,
  })) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const v = cleanEmployee(await req.json().catch(() => ({})));
  if ("error" in v) return bad(v.error);
  if (v.value.userId && staff.byUser(v.value.userId)) return bad("That team member is already linked to someone in HR");
  const e = staff.create(v.value as Parameters<typeof staff.create>[0]);
  audit(auth.user.id, "hr.staff.create", e.name);
  return NextResponse.json({ employee: e });
}
