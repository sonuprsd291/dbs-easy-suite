import { NextRequest, NextResponse, connection } from "next/server";
import { leave, staff, hrSettings } from "@/lib/hr-db";
import { comingUp, dayBoard } from "@/lib/hr-views";
import { isDate, requireHr } from "@/lib/hr-api";

/** The attendance board for a day, leave waiting for a decision, and the week's birthdays, work anniversaries and leave. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const d = req.nextUrl.searchParams.get("date");
  const board = dayBoard(isDate(d) ? d : undefined);
  const names = new Map(staff.list(true).map((e) => [e.id, e.name]));
  const types = new Map(hrSettings().leaveTypes.map((t) => [t.id, t.name]));
  const pending = leave.list({ status: "pending" }).map((l) => ({ ...l, name: names.get(l.employeeId) ?? "–", typeName: types.get(l.typeId) ?? "Leave" }));
  return NextResponse.json({ ...board, pending, coming: comingUp() }, { headers: { "Cache-Control": "private, no-store" } });
}
