/** MCP tools for DBS Easy HR: who's in today, staff, attendance, leave and payroll. Punching in stays in the app (selfie, location, office Wi-Fi). */
import { S, ToolError, findOne, isDate, isMonth, must, pick, rupees, str, todayIst, toRupees, type Ctx, type Tool } from "./shared";

import * as todayRoute from "@/app/api/hr/today/route";
import * as meRoute from "@/app/api/hr/me/route";
import * as metaRoute from "@/app/api/hr/meta/route";
import * as staffRoute from "@/app/api/hr/staff/route";
import * as staffOneRoute from "@/app/api/hr/staff/[id]/route";
import * as attendanceRoute from "@/app/api/hr/attendance/route";
import * as leaveRoute from "@/app/api/hr/leave/route";
import * as leaveOneRoute from "@/app/api/hr/leave/[id]/route";
import * as payrollRoute from "@/app/api/hr/payroll/route";
import * as payrollOneRoute from "@/app/api/hr/payroll/[id]/route";

type Staff = Record<string, unknown> & { id: string; name: string; code: string | null; phone: string | null; status: string };
type Leave = Record<string, unknown> & { id: string; employeeId: string; typeId: string; fromDate: string; toDate: string; status: string };
type Meta = { role: "manager" | "member"; me: { id: string; name: string } | null; settings: { leaveTypes: { id: string; name: string; perYear: number; paid: boolean }[]; shifts: unknown[]; holidays: { date: string; name: string }[] } };

async function meta(ctx: Ctx) { return must(await ctx.call(metaRoute.GET, "/api/hr/meta")) as Meta; }
async function staffList(ctx: Ctx) {
  const r = await ctx.call(staffRoute.GET, "/api/hr/staff");
  if (r.status === 403) throw new ToolError("Only HR managers can look up other people. Use \"me\".");
  return (must(r) as { staff: Staff[] }).staff;
}
/** "me" (default) → the person's own HR record; otherwise (managers) by id, code or name */
async function staffId(ctx: Ctx, v: string): Promise<string> {
  if (!v || v === "me") {
    const m = await meta(ctx);
    if (!m.me) throw new ToolError("You aren't set up in HR yet. Ask HR to add you.");
    return m.me.id;
  }
  return findOne(await staffList(ctx), v, "staff member", (e) => [e.name, e.code]).id;
}
const leaveOut = (l: Leave) => ({ id: l.id, who: l.name, type: l.typeName, from: l.fromDate, to: l.toDate, days: l.days, half: l.half || undefined, status: l.status, reason: l.reason ?? undefined, requested_at: l.createdAt });
const slipOut = (p: Record<string, unknown>) => ({ id: p.id, month: p.month, status: p.status, net_rupees: rupees(Number(p.net) || 0) });

export const HR_TOOLS: Tool[] = [
  {
    name: "my_hr", title: "My attendance, leave and payslips", app: "hr", readOnly: true,
    description: "The person's own HR: today's punch, this month's attendance summary, leave balances and requests, upcoming holidays and payslips (rupees).",
    input: S.obj({}),
    run: async (ctx) => {
      const r = must(await ctx.call(meRoute.GET, "/api/hr/me")) as Record<string, unknown>;
      if (!r.linked) return { linked: false, note: "Not set up in HR yet: no staff record is linked to this login.", url: `${ctx.origin}/hr/me` };
      const month = (r.month ?? {}) as Record<string, unknown>;
      return { ...pick(r, ["employee", "shift", "date", "off", "holidayName", "today"]),
        this_month: pick(month, ["month", "present", "late", "absent", "leave"]),
        balances: r.balances, leaves: ((r.leaves as Leave[]) ?? []).slice(0, 10).map((l) => ({ ...leaveOut(l), type: (r.leaveTypes as { id: string; name: string }[] | undefined)?.find((t) => t.id === l.typeId)?.name ?? l.typeId })),
        holidays: r.holidays, payslips: ((r.payslips as Record<string, unknown>[]) ?? []).map((p) => ({ ...slipOut(p), gross_rupees: rupees(Number(p.gross) || 0) })), url: `${ctx.origin}/hr/me` };
    },
  },
  {
    name: "attendance_board", title: "Who's in today", app: "hr", readOnly: true,
    description: "HR managers: everyone's state on a day (in, late, out, half day, on leave, absent, weekly off, not yet in) with punch times, plus leave requests waiting for a decision.",
    input: S.obj({ date: S.date("The day (default today)") }),
    run: async (ctx, a) => {
      if (str(a.date) && !isDate(str(a.date))) throw new ToolError("date must be YYYY-MM-DD");
      const r = must(await ctx.call(todayRoute.GET, "/api/hr/today", { query: { date: str(a.date) || undefined } })) as { date: string; counts: unknown; rows: Record<string, unknown>[]; pending: Leave[] };
      return { date: r.date, counts: r.counts,
        people: r.rows.map((x) => ({ ...pick(x, ["id", "name", "designation", "state", "inAt", "outAt", "site", "shift", "leaveName", "offName"]), late_minutes: x.lateMins || undefined, worked_minutes: x.workMins || undefined })),
        pending_leave: r.pending.map(leaveOut), url: `${ctx.origin}/hr/attendance` };
    },
  },
  {
    name: "list_staff", title: "List staff", app: "hr", readOnly: true,
    description: "HR managers: everyone in HR with designation, department, today's state and monthly salary (rupees).",
    input: S.obj({ query: S.str("Text to match in name, code, designation or department"), include_left: S.bool("Include people who've left (default false)") }),
    run: async (ctx, a) => {
      const q = str(a.query).toLowerCase();
      const list = (await staffList(ctx)).filter((e) => (a.include_left || e.status === "active") && (!q || [e.name, e.code, e.designation, e.department].some((x) => typeof x === "string" && x.toLowerCase().includes(q))));
      return { total: list.length, staff: list.map((e) => ({ ...pick(e, ["id", "code", "name", "phone", "designation", "department", "status", "joinedOn", "today"]), monthly_salary_rupees: rupees(Number(e.monthly) || 0), url: `${ctx.origin}/hr/staff/${e.id}` })) };
    },
  },
  {
    name: "get_staff", title: "Get a staff member", app: "hr", readOnly: true,
    description: "HR managers: one person's profile, salary structure, leave balances and recent leave, advances and payslips (rupees).",
    input: S.obj({ staff: S.str("Their id, code or name") }, ["staff"]),
    run: async (ctx, a) => {
      const id = await staffId(ctx, str(a.staff) || "me");
      const r = must(await ctx.call(staffOneRoute.GET, `/api/hr/staff/${id}`, { params: { id } })) as { employee: Record<string, unknown>; balances: unknown; leaves: Leave[]; advances: Record<string, unknown>[]; payslips: Record<string, unknown>[] };
      const m = await meta(ctx);
      const types = new Map(m.settings.leaveTypes.map((t) => [t.id, t.name]));
      const { punchToken: _p, ...e } = r.employee; // eslint-disable-line @typescript-eslint/no-unused-vars
      return { ...toRupees(e), balances: r.balances, leaves: r.leaves.map((l) => ({ ...leaveOut(l), type: types.get(l.typeId) ?? l.typeId })),
        advances: r.advances.map((x) => ({ ...pick(x, ["id", "kind", "givenOn", "status", "note"]), amount_rupees: rupees(Number(x.amount) || 0), monthly_cut_rupees: rupees(Number(x.monthlyCut) || 0), recovered_rupees: rupees(Number(x.recovered) || 0) })),
        payslips: r.payslips.map(slipOut), url: `${ctx.origin}/hr/staff/${id}` };
    },
  },
  {
    name: "attendance_month", title: "A month's attendance", app: "hr", readOnly: true,
    description: "One person's attendance for a month: each day's kind (present, half, absent, leave, holiday, weekoff) and the punch records. Your own, or anyone's for HR managers.",
    input: S.obj({ staff: S.str("\"me\" (default), or their id, code or name"), month: S.month("The month (default this month)") }),
    run: async (ctx, a) => {
      const month = str(a.month) || todayIst().slice(0, 7);
      if (!isMonth(month)) throw new ToolError("month must be YYYY-MM");
      const id = await staffId(ctx, str(a.staff));
      const r = must(await ctx.call(attendanceRoute.GET, "/api/hr/attendance", { query: { employeeId: id, month } })) as { month: string; days: string[]; records: Record<string, unknown>[] };
      // Only days up to today count in the current month (later workdays are shown as "upcoming")
      const today = todayIst(), upto = month === today.slice(0, 7) ? Number(today.slice(8)) : month < today.slice(0, 7) ? r.days.length : 0;
      const past = r.days.slice(0, upto), count = (k: string) => past.filter((d) => d === k).length;
      return { month: r.month, days_so_far: upto, summary: { present: count("present") + count("half") / 2, half_days: count("half"), absent: count("absent"), leave: count("leave") + count("unpaid"), holidays: count("holiday"), weekly_off: count("weekoff") },
        days: Object.fromEntries(r.days.map((d, i) => [`${month}-${String(i + 1).padStart(2, "0")}`, i < upto || ["holiday", "weekoff", "leave", "unpaid"].includes(d) ? d : "upcoming"])), records: r.records };
    },
  },
  {
    name: "list_leave", title: "Leave requests", app: "hr", readOnly: true,
    description: "Leave requests: everyone's for HR managers (filter by status or person), the person's own otherwise.",
    input: S.obj({ status: S.str("pending, approved, rejected or cancelled", { enum: ["pending", "approved", "rejected", "cancelled"] }), staff: S.str("Managers: only this person (id, code or name)") }),
    run: async (ctx, a) => {
      const query: Record<string, string | undefined> = { status: str(a.status) || undefined };
      if (str(a.staff) && str(a.staff) !== "me") query.employeeId = await staffId(ctx, str(a.staff));
      const r = must(await ctx.call(leaveRoute.GET, "/api/hr/leave", { query })) as { leaves: Leave[] };
      return { total: r.leaves.length, leaves: r.leaves.slice(0, 200).map(leaveOut), url: `${ctx.origin}/hr/leave` };
    },
  },
  {
    name: "request_leave", title: "Request leave", app: "hr", readOnly: false,
    description: "Ask for leave for the person (HR managers are told). A manager recording leave for someone else approves it straight away.",
    input: S.obj({
      type: S.str("Kind of leave, e.g. Casual leave, Sick leave, Unpaid leave"), from_date: S.date("First day"), to_date: S.date("Last day (default: same day)"),
      half: S.bool("Half day"), reason: S.str("Why"), staff: S.str("Managers: who it's for (id, code or name); default the person themselves"),
    }, ["type", "from_date"]),
    run: async (ctx, a) => {
      if (!isDate(str(a.from_date)) || (str(a.to_date) && !isDate(str(a.to_date)))) throw new ToolError("Dates must be YYYY-MM-DD");
      const m = await meta(ctx);
      const type = findOne(m.settings.leaveTypes, str(a.type), "kind of leave", (t) => [t.name]);
      const body: Record<string, unknown> = { typeId: type.id, fromDate: str(a.from_date), toDate: str(a.to_date) || undefined, half: !!a.half, reason: str(a.reason) || undefined };
      if (str(a.staff) && str(a.staff) !== "me") body.employeeId = await staffId(ctx, str(a.staff));
      const r = must(await ctx.call(leaveRoute.POST, "/api/hr/leave", { method: "POST", body })) as { leave: Leave };
      return { requested: true, ...leaveOut({ ...r.leave, typeName: type.name }), url: `${ctx.origin}/hr/leave` };
    },
  },
  {
    name: "decide_leave", title: "Approve, reject or cancel leave", app: "hr", readOnly: false,
    description: "HR managers approve or reject a request; the person themselves can cancel their own pending request.",
    input: S.obj({ leave_id: S.str("The leave request's id"), decision: S.str("approved, rejected or cancelled", { enum: ["approved", "rejected", "cancelled"] }) }, ["leave_id", "decision"]),
    run: async (ctx, a) => {
      const id = str(a.leave_id);
      const r = must(await ctx.call(leaveOneRoute.PATCH, `/api/hr/leave/${id}`, { method: "PATCH", params: { id }, body: { status: str(a.decision) } })) as { leave: Leave };
      return { id: r.leave.id, status: r.leave.status, from: r.leave.fromDate, to: r.leave.toDate };
    },
  },
  {
    name: "mark_attendance", title: "Mark attendance by hand", app: "hr", readOnly: false,
    description: "HR managers set someone's day: present, half, absent or leave, with in/out times, when a punch was missed or wrong.",
    input: S.obj({
      staff: S.str("Their id, code or name"), date: S.date("The day"),
      status: S.str("present, half, absent or leave", { enum: ["present", "half", "absent", "leave"] }),
      in_time: S.str("Clock-in, HH:MM (24h)"), out_time: S.str("Clock-out, HH:MM"), note: S.str("Why it was set by hand"),
    }, ["staff", "date", "status"]),
    run: async (ctx, a) => {
      if (!isDate(str(a.date))) throw new ToolError("date must be YYYY-MM-DD");
      const employeeId = await staffId(ctx, str(a.staff));
      const r = must(await ctx.call(attendanceRoute.POST, "/api/hr/attendance", { method: "POST", body: { employeeId, date: str(a.date), status: str(a.status), inTime: str(a.in_time) || undefined, outTime: str(a.out_time) || undefined, note: str(a.note) || undefined } })) as { attendance: unknown };
      return { marked: true, attendance: r.attendance };
    },
  },
  {
    name: "payroll_runs", title: "Payroll months", app: "hr", readOnly: true,
    description: "HR managers: each month's payroll with its status (draft, final, paid) and totals: gross, deductions, net, employer cost, PF, ESI, PT and TDS (rupees).",
    input: S.obj({}),
    run: async (ctx) => {
      const r = must(await ctx.call(payrollRoute.GET, "/api/hr/payroll")) as { runs: Record<string, unknown>[] };
      return r.runs.map((run) => ({ ...pick(run, ["id", "month", "status", "finalisedAt", "paidAt"]), totals: toRupees(run.totals), url: `${ctx.origin}/hr/payroll/${run.id}` }));
    },
  },
  {
    name: "get_payroll_run", title: "A month's payslips", app: "hr", readOnly: true,
    description: "HR managers: one payroll month with every person's paid days, gross, deductions and net pay (rupees).",
    input: S.obj({ month: S.month("The month"), run_id: S.str("Or the payroll run's id") }),
    run: async (ctx, a) => {
      let id = str(a.run_id);
      if (!id) {
        if (!isMonth(str(a.month))) throw new ToolError("Give month as YYYY-MM or a run_id");
        const runs = (must(await ctx.call(payrollRoute.GET, "/api/hr/payroll")) as { runs: { id: string; month: string }[] }).runs;
        id = runs.find((x) => x.month === str(a.month))?.id ?? "";
        if (!id) throw new ToolError(`Payroll for ${str(a.month)} hasn't been worked out yet`);
      }
      const r = must(await ctx.call(payrollOneRoute.GET, `/api/hr/payroll/${id}`, { params: { id } })) as { run: Record<string, unknown>; slips: Record<string, unknown>[] };
      return { ...pick(r.run, ["id", "month", "status", "finalisedAt", "paidAt"]), totals: toRupees(r.run.totals),
        slips: r.slips.map((s) => { const d = (s.data ?? {}) as Record<string, unknown>; return { id: s.id, name: d.name, designation: d.designation, paid_days: d.paidDays, lop_days: d.lopDays,
          gross_rupees: rupees(Number(d.gross) || 0), deductions_rupees: rupees(Number(d.totalDeductions) || 0), net_rupees: rupees(Number(s.net) || 0), pay_mode: d.payMode }; }),
        url: `${ctx.origin}/hr/payroll/${id}` };
    },
  },
];
