import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { payroll } from "@/lib/hr-db";
import { bad, isMonth, requireHr } from "@/lib/hr-api";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  return NextResponse.json({ runs: payroll.runs() }, { headers: { "Cache-Control": "private, no-store" } });
}

/** Work out a month's salary for everyone: { month: "2026-11" }. Redoes a draft; a locked month is left alone. */
export async function POST(req: NextRequest) {
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const { month } = await req.json().catch(() => ({}));
  if (!isMonth(month)) return bad("Pick a month");
  if (month > new Date(Date.now() + 330 * 60000).toISOString().slice(0, 7)) return bad("That month hasn't started yet");
  const cur = payroll.byMonth(month);
  if (cur && cur.status !== "draft") return bad("That month is already locked. Reopen it to change it.");
  const run = payroll.build(month, auth.user.id);
  if (!run.totals.staff) { payroll.remove(run.id); return bad("Nobody has a salary set yet. Add salaries on each person's page first."); }
  audit(auth.user.id, "hr.payroll.build", month);
  return NextResponse.json({ run });
}
