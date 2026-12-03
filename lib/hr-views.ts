/** DBS Easy HR: the shapes the screens read (today board, someone's own view). */
import { attendance, hrSettings, leave, monthDays, monthKinds, offKind, payroll, shiftOf, staff, todayIst, istMinutes, type Attendance, type Employee } from "@/lib/hr-db";
import { hm } from "@/lib/hr-pay";

export type TodayState = "in" | "out" | "late" | "leave" | "off" | "absent" | "notyet" | "half";
export type TodayRow = {
  id: string; name: string; designation: string | null; phone: string | null; state: TodayState; inAt: string | null; outAt: string | null;
  lateMins: number; workMins: number; photo: string | null; site: string | null; shift: string; offName: string | null; leaveName: string | null;
};

/** Where everyone is today (or on a past date). */
export function dayBoard(date = todayIst()) {
  const s = hrSettings(), today = todayIst();
  const nowMin = istMinutes(new Date().toISOString());
  const atts = new Map(attendance.forDate(date).map((a) => [a.employeeId, a]));
  const leaves = leave.approvedIn(date, date);
  const types = new Map(s.leaveTypes.map((t) => [t.id, t.name]));
  const rows: TodayRow[] = staff.list().filter((e) => (!e.joinedOn || e.joinedOn <= date) && (!e.leftOn || e.leftOn >= date)).map((e) => {
    const a = atts.get(e.id), sh = shiftOf(e, s), off = offKind(e, date, s), l = leaves.find((x) => x.employeeId === e.id);
    let state: TodayState;
    if (a?.status === "leave" || (l && !a?.inAt)) state = "leave";
    else if (a?.inAt) state = a.outAt ? (a.status === "half" ? "half" : "out") : a.lateMins > 0 ? "late" : "in";
    else if (a?.status === "present" || a?.status === "half") state = a.status === "half" ? "half" : "out";
    else if (a?.status === "absent") state = "absent";
    else if (off) state = "off";
    else if (!e.track) state = "in";
    else state = date < today || (date === today && nowMin > hm(sh.start) + sh.grace + 60) ? "absent" : "notyet";
    return {
      id: e.id, name: e.name, designation: e.designation, phone: e.phone, state, inAt: a?.inAt ?? null, outAt: a?.outAt ?? null,
      lateMins: a?.lateMins ?? 0, workMins: a?.workMins ?? 0, photo: a?.inPhoto ?? null, site: a?.site ?? null, shift: `${sh.start}–${sh.end}`,
      offName: off === "holiday" ? s.holidays.find((h) => h.date === date)?.name ?? "Holiday" : off ? "Weekly off" : null,
      leaveName: l ? `${types.get(l.typeId) ?? "Leave"}${l.half ? " (half day)" : ""}` : null,
    };
  });
  const c = (st: TodayState[]) => rows.filter((r) => st.includes(r.state)).length;
  return {
    date, rows,
    counts: { total: rows.length, in: c(["in", "late", "out", "half"]), late: rows.filter((r) => r.lateMins > 0).length, leave: c(["leave"]), absent: c(["absent"]), notyet: c(["notyet"]), off: c(["off"]) },
  };
}

/** Someone's own HR: today, this month, leave and payslips. */
export function selfView(e: Employee) {
  const s = hrSettings(), date = todayIst(), month = date.slice(0, 7);
  const sh = shiftOf(e, s);
  const n = monthDays(month), from = `${month}-01`, to = `${month}-${String(n).padStart(2, "0")}`;
  const atts = attendance.range(e.id, from, to);
  const kinds = monthKinds(e, month, s, atts);
  const today = atts.find((a) => a.date === date) ?? null;
  const pastKinds = kinds.slice(0, Number(date.slice(8)));
  return {
    employee: { id: e.id, name: e.name, designation: e.designation, code: e.code, phone: e.phone, joinedOn: e.joinedOn },
    shift: sh, date, off: offKind(e, date, s), holidayName: s.holidays.find((h) => h.date === date)?.name ?? null,
    rules: { selfie: s.selfie, wifi: s.wifiOnly && s.networks.length > 0, onSite: s.onSite && s.sites.length > 0, sites: s.sites.map((x) => ({ name: x.name, lat: x.lat, lng: x.lng, radius: x.radius })) },
    today: today && shapeAtt(today),
    month: { month, days: kinds, present: pastKinds.filter((k) => k === "present").length + pastKinds.filter((k) => k === "half").length / 2,
      late: atts.filter((a) => a.lateMins > 0).length, absent: pastKinds.filter((k) => k === "absent").length, leave: kinds.filter((k) => k === "leave" || k === "unpaid").length,
      records: atts.map(shapeAtt) },
    leaveTypes: s.leaveTypes, balances: leave.balances(e.id), leaves: leave.list({ employeeId: e.id }).slice(0, 30),
    holidays: s.holidays.filter((h) => h.date >= date).slice(0, 6),
    payslips: payroll.slipsFor(e.id).slice(0, 12).map((p) => ({ id: p.id, month: p.month, net: p.net, gross: p.data.gross, status: p.status })),
  };
}
/** Punch details without the exact coordinates (staff don't need them back). */
export const shapeAtt = (a: Attendance) => ({
  date: a.date, status: a.status, inAt: a.inAt, outAt: a.outAt, lateMins: a.lateMins, workMins: a.workMins, otMins: a.otMins, site: a.site, source: a.source, note: a.note,
});
