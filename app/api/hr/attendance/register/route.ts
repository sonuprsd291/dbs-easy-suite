import { NextRequest, NextResponse, connection } from "next/server";
import { toCsv } from "@/lib/csv";
import { monthRegister, REGISTER_CODE } from "@/lib/hr-views";
import { bad, isMonth, requireHr } from "@/lib/hr-api";

/** ?month=YYYY-MM → everyone's days and totals · &format=csv → the same as a spreadsheet (muster roll). */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const month = req.nextUrl.searchParams.get("month");
  if (!isMonth(month)) return bad("Pick a month");
  const reg = monthRegister(month);
  if (req.nextUrl.searchParams.get("format") !== "csv") return NextResponse.json(reg, { headers: { "Cache-Control": "private, no-store" } });
  const nums = Array.from({ length: reg.daysInMonth }, (_, i) => i + 1);
  const hrs = (m: number) => (m / 60).toFixed(1);
  const csv = toCsv([
    ["Employee code", "Name", "Designation", ...nums.map(String), "Present", "Half days", "Absent", "Paid leave", "Unpaid leave", "Weekly offs & holidays", "Paid days", "Late days", "Hours worked", "Overtime hours"],
    ...reg.rows.map((r) => [r.code, r.name, r.designation, ...r.days.map((d) => REGISTER_CODE[d]), r.totals.present, r.totals.half, r.totals.absent, r.totals.leave, r.totals.unpaid, r.totals.off, r.totals.paidDays, r.totals.lateDays, hrs(r.totals.workMins), hrs(r.totals.otMins)]),
    [],
    ["P = present, HD = half day, A = absent, L = paid leave, LOP = unpaid leave, WO = weekly off, H = holiday"],
    ...(reg.inProgress ? [["Month in progress: totals are up to today"]] : []),
  ]);
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="attendance-${month}.csv"`, "Cache-Control": "private, no-store" } });
}
