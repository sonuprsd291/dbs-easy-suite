import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { attendance, hrDb, monthDays, monthKinds, staff, hrSettings, todayIst } from "@/lib/hr-db";
import { dayBoard, shapeAtt } from "@/lib/hr-views";
import { bad, isDate, isMonth, notFound, requireHr } from "@/lib/hr-api";

/** ?date= → everyone that day · ?employeeId=&month= → one person's month (themselves, or anyone for managers). */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireHr(req);
  if ("error" in auth) return auth.error;
  const sp = req.nextUrl.searchParams, empId = sp.get("employeeId"), month = sp.get("month");
  if (empId && isMonth(month)) {
    const e = staff.get(empId);
    if (!e || (auth.role !== "manager" && e.userId !== auth.user.id)) return notFound();
    const n = monthDays(month), atts = attendance.range(e.id, `${month}-01`, `${month}-${String(n).padStart(2, "0")}`);
    return NextResponse.json({ month, days: monthKinds(e, month, hrSettings(), atts), records: atts.map(shapeAtt) }, { headers: { "Cache-Control": "private, no-store" } });
  }
  if (auth.role !== "manager") return bad("Only HR managers can see everyone's attendance", 403);
  const d = sp.get("date");
  return NextResponse.json(dayBoard(isDate(d) ? d : undefined), { headers: { "Cache-Control": "private, no-store" } });
}

/**
 * A manager sets someone's day by hand: { employeeId, date, status, inTime?, outTime?, note? } or { clear: true }.
 * Several people at once: { employeeIds: [...], date, status } (no times).
 */
export async function POST(req: NextRequest) {
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  if (Array.isArray(b.employeeIds)) {
    if (!isDate(b.date)) return bad("Pick a date");
    if (b.date > todayIst()) return bad("That day hasn't come yet");
    if (!["present", "half", "absent"].includes(b.status)) return bad("Pick present, half day or absent");
    const people = [...new Set((b.employeeIds as unknown[]).map(String))].slice(0, 500).map((id) => staff.get(id)).filter((e): e is NonNullable<typeof e> => !!e);
    if (!people.length) return bad("Pick someone");
    hrDb().transaction(() => { for (const e of people) attendance.mark(e.id, b.date, { status: b.status }, auth.user.id); })();
    audit(auth.user.id, "hr.attendance.mark", `${people.length} people ${b.date} ${b.status}`);
    return NextResponse.json({ marked: people.length });
  }
  const e = typeof b.employeeId === "string" ? staff.get(b.employeeId) : null;
  if (!e) return bad("Pick someone");
  if (!isDate(b.date)) return bad("Pick a date");
  if (b.clear) { attendance.clear(e.id, b.date); audit(auth.user.id, "hr.attendance.clear", `${e.name} ${b.date}`); return NextResponse.json({ ok: true }); }
  if (!["present", "half", "absent", "leave", "holiday", "weekoff"].includes(b.status)) return bad("Pick present, half day, absent or leave");
  const t = (x: unknown) => x === undefined ? undefined : x === null || x === "" ? null : typeof x === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(x) ? x : false;
  const inTime = t(b.inTime), outTime = t(b.outTime);
  if (inTime === false || outTime === false) return bad("Times must look like 09:30");
  const a = attendance.mark(e.id, b.date, { status: b.status, inTime, outTime, note: typeof b.note === "string" ? b.note.slice(0, 300) || null : undefined }, auth.user.id);
  audit(auth.user.id, "hr.attendance.mark", `${e.name} ${b.date} ${b.status}`);
  return NextResponse.json({ attendance: shapeAtt(a) });
}
