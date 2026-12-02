import { NextRequest, NextResponse, connection } from "next/server";
import { leave, staff, hrSettings } from "@/lib/hr-db";
import { dayBoard } from "@/lib/hr-views";
import { isDate, requireHr } from "@/lib/hr-api";

/** The attendance board for a day, and leave waiting for a decision. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const d = req.nextUrl.searchParams.get("date");
  const board = dayBoard(isDate(d) ? d : undefined);
  const names = new Map(staff.list(true).map((e) => [e.id, e.name]));
  const types = new Map(hrSettings().leaveTypes.map((t) => [t.id, t.name]));
  const pending = leave.list({ status: "pending" }).map((l) => ({ ...l, name: names.get(l.employeeId) ?? "–", typeName: types.get(l.typeId) ?? "Leave" }));
  return NextResponse.json({ ...board, pending }, { headers: { "Cache-Control": "private, no-store" } });
}
