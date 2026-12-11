/** DBS Easy HR: the shapes the screens read (today board, someone's own view). */
import { attendance, hrSettings, leave, monthDays, monthKinds, offKind, payroll, punchDay, shiftOf, staff, todayIst, istMinutes, type Attendance, type Employee } from "@/lib/hr-db";
import { hm, type DayKind } from "@/lib/hr-pay";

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
  // A night shift still open from yesterday shows as today's punch until they punch out
  const pd = punchDay(e, s);
  const today = (pd === date ? atts.find((a) => a.date === date) : attendance.get(e.id, pd)) ?? null;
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

// ── the month's register (muster roll) ───────────────────────────────────────

/** What a day shows in the register; "upcoming" for working days still to come. */
export type RegisterCell = DayKind | "upcoming";
export type RegisterRow = {
  id: string; name: string; code: string | null; designation: string | null; status: Employee["status"];
  days: RegisterCell[]; late: number[]; missedOut: number[];
  totals: { present: number; half: number; absent: number; leave: number; unpaid: number; off: number; paidDays: number; lateDays: number; otMins: number; workMins: number };
};
/** Short codes for the register and its spreadsheet */
export const REGISTER_CODE: Record<RegisterCell, string> = {
  present: "P", half: "HD", absent: "A", leave: "L", unpaid: "LOP", holiday: "H", weekoff: "WO", notjoined: "", upcoming: "",
};

/** Everyone's days for a month, with totals (counted up to today for the month in progress). */
export function monthRegister(month: string) {
  const s = hrSettings(), n = monthDays(month), today = todayIst();
  const from = `${month}-01`, to = `${month}-${String(n).padStart(2, "0")}`;
  const atts = attendance.rangeAll(from, to), leaves = leave.approvedIn(from, to);
  const people = staff.list(true).filter((e) => (!e.joinedOn || e.joinedOn <= to) && (!e.leftOn || e.leftOn >= from) && (e.status === "active" || !!e.leftOn));
  const rows: RegisterRow[] = people.map((e) => {
    const a = atts.filter((x) => x.employeeId === e.id);
    const kinds = monthKinds(e, month, s, a, leaves.filter((l) => l.employeeId === e.id));
    // Days still to come (and today, until they punch) show what's planned: leave, holidays and offs, else blank
    const ahead = kinds.map((_, i) => { const d = `${month}-${String(i + 1).padStart(2, "0")}`; return d > today || (d === today && !a.some((x) => x.date === d)); });
    const days: RegisterCell[] = kinds.map((k, i) => (ahead[i] && (k === "present" || k === "absent") ? "upcoming" : k));
    const t = { present: 0, half: 0, absent: 0, leave: 0, unpaid: 0, off: 0, paidDays: 0, lateDays: 0, otMins: 0, workMins: 0 };
    let counted = 0, lop = 0;
    for (const [i, k] of days.entries()) {
      if (ahead[i]) continue;
      counted++;
      if (k === "present") t.present++;
      else if (k === "half") { t.half++; lop += 0.5; }
      else if (k === "absent") { t.absent++; lop++; }
      else if (k === "leave") t.leave++;
      else if (k === "unpaid") { t.unpaid++; lop++; }
      else if (k === "holiday" || k === "weekoff") t.off++;
      else lop++; // before joining / after leaving
    }
    t.paidDays = counted - lop;
    const late = a.filter((x) => x.lateMins > 0).map((x) => Number(x.date.slice(8)));
    const missedOut = a.filter((x) => x.inAt && !x.outAt && x.date < today && (x.status === "present" || x.status === "half")).map((x) => Number(x.date.slice(8)));
    t.lateDays = late.length; t.otMins = a.reduce((m, x) => m + (x.otMins || 0), 0); t.workMins = a.reduce((m, x) => m + (x.workMins || 0), 0);
    return { id: e.id, name: e.name, code: e.code, designation: e.designation, status: e.status, days, late, missedOut, totals: t };
  });
  return {
    month, daysInMonth: n, firstDow: new Date(from + "T00:00:00Z").getUTCDay(), inProgress: from <= today && today <= to,
    holidays: s.holidays.filter((h) => h.date >= from && h.date <= to), rows,
  };
}

// ── coming up: birthdays, work anniversaries, leave ──────────────────────────

export type ComingUp = { id: string; name: string; phone?: string | null; kind: "birthday" | "anniversary" | "leave"; date: string; years?: number; leaveName?: string; toDate?: string; half?: boolean };

/** The next `days` days (today included) of birthdays and work anniversaries, and leave starting after today. */
export function comingUp(date = todayIst(), days = 7): ComingUp[] {
  const s = hrSettings(), people = staff.list();
  const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const dates = Array.from({ length: days }, (_, i) => { const d = new Date(date + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); });
  // 29 Feb birthdays are kept on 28 Feb in other years
  const onDay = (iso: string | null, y: number) => { if (!iso) return null; const md = iso.slice(5); return md === "02-29" && !isLeap(y) ? "02-28" : md; };
  const out: ComingUp[] = [];
  for (const d of dates) {
    const y = Number(d.slice(0, 4)), md = d.slice(5);
    for (const e of people) {
      if (onDay(e.dob, y) === md && e.dob! < d) out.push({ id: e.id, name: e.name, phone: e.phone, kind: "birthday", date: d });
      const yrs = e.joinedOn ? y - Number(e.joinedOn.slice(0, 4)) : 0;
      if (yrs >= 1 && onDay(e.joinedOn, y) === md) out.push({ id: e.id, name: e.name, phone: e.phone, kind: "anniversary", date: d, years: yrs });
    }
  }
  const names = new Map(people.map((e) => [e.id, e.name])), types = new Map(s.leaveTypes.map((t) => [t.id, t.name]));
  for (const l of leave.startingIn(dates[1] ?? date, dates[dates.length - 1])) {
    const name = names.get(l.employeeId);
    if (name) out.push({ id: l.employeeId, name, kind: "leave", date: l.fromDate, toDate: l.toDate, half: l.half, leaveName: types.get(l.typeId) ?? "Leave" });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
}
