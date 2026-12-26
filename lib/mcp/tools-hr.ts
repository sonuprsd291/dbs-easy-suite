/** MCP tools: HR. Payroll can be read, never run, locked or paid. IDs, bank details and punch links stay out. */
import * as metaRoute from "@/app/api/hr/meta/route";
import * as todayRoute from "@/app/api/hr/today/route";
import * as meRoute from "@/app/api/hr/me/route";
import * as staffRoute from "@/app/api/hr/staff/route";
import * as personRoute from "@/app/api/hr/staff/[id]/route";
import * as attendanceRoute from "@/app/api/hr/attendance/route";
import * as registerRoute from "@/app/api/hr/attendance/register/route";
import * as leaveRoute from "@/app/api/hr/leave/route";
import * as leaveOneRoute from "@/app/api/hr/leave/[id]/route";
import * as payrollRoute from "@/app/api/hr/payroll/route";
import * as payRunRoute from "@/app/api/hr/payroll/[id]/route";
import * as payslipRoute from "@/app/api/hr/payslip/[id]/route";
import { S, ToolError, byName, money, must, pick, rupees, str, today, type Ctx, type Row, type Tool } from "./kit";

type Named = { id: string; name: string };
const meta = async (ctx: Ctx) => must(await ctx.call(metaRoute.GET, "/api/hr/meta")) as { role: string; staff: Named[]; settings: { leaveTypes: Named[] } };
const person = async (ctx: Ctx, v: unknown) => byName((await meta(ctx)).staff, str(v), "staff member");
const leaveOut = (l: Row) => ({ ...pick(l, ["id", "name", "fromDate", "toDate", "days", "reason", "status", "createdAt"]), type: l.typeName, ...(l.half ? { half_day: true } : {}) });
const line = (l: Row) => ({ name: l.name, amount_rupees: rupees(Number(l.amount)) });
const slipOut = (p: Row & { data: Record<string, Row[]> & Row }) => ({
  id: p.id, name: p.data.name, month: p.month, ...pick(p.data, ["code", "designation", "department", "daysInMonth", "paidDays", "lopDays", "presentDays", "leaveDays", "offDays"]),
  earnings: p.data.earnings.map(line), deductions: p.data.deductions.map(line), gross_rupees: rupees(Number(p.data.gross)), deductions_rupees: rupees(Number(p.data.totalDeductions)), net_rupees: rupees(Number(p.net)),
});
const WHO = "Staff member's name or id";

export const HR_TOOLS: Tool[] = [
  {
    name: "my_hr", title: "My HR", app: "hr", readOnly: true,
    description: "The person's own HR: today's punch, this month's attendance, leave balances and requests, coming holidays and payslips.",
    input: S.obj({}),
    run: async (ctx) => {
      const r = must(await ctx.call(meRoute.GET, "/api/hr/me")) as Row & { month?: Row; leaves?: Row[]; leaveTypes?: Named[] };
      if (!r.linked) return { linked: false, note: "This person isn't linked to a staff record in HR yet" };
      return money({ ...pick(r, ["employee", "shift", "date", "off", "holidayName", "today", "balances", "holidays", "payslips"]), month: pick(r.month ?? {}, ["month", "present", "late", "absent", "leave"]),
        leaves: (r.leaves ?? []).map((l) => leaveOut({ ...l, typeName: r.leaveTypes?.find((t) => t.id === l.typeId)?.name })) }, ["net", "gross"]);
    },
  },
  {
    name: "attendance_today", title: "Attendance for a day", app: "hr", readOnly: true,
    description: "Who is in, late, on leave, off or absent on a day, leave requests waiting for a decision, and coming birthdays and work anniversaries. For HR managers.",
    input: S.obj({ date: S.str("YYYY-MM-DD (default today)") }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(todayRoute.GET, "/api/hr/today", { query: { date: str(a.date) } })) as Row & { rows: Row[]; pending: Row[]; coming: Row[] };
      return { date: r.date, counts: r.counts, people: r.rows.map((x) => pick(x, ["id", "name", "designation", "state", "inAt", "outAt", "lateMins", "workMins", "site", "shift", "offName", "leaveName"])),
        leave_waiting: r.pending.map(leaveOut), coming_up: r.coming.map((x) => pick(x, ["name", "kind", "date", "toDate", "years", "leaveName"])) };
    },
  },
  {
    name: "attendance_register", title: "Month's attendance", app: "hr", readOnly: true,
    description: "Everyone's attendance totals for a month: present, half days, absent, leave, paid days, late days, hours and overtime. For HR managers.",
    input: S.obj({ month: S.str("YYYY-MM (default this month)") }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(registerRoute.GET, "/api/hr/attendance/register", { query: { month: str(a.month) || today().slice(0, 7) } })) as Row & { rows: Row[] };
      return { ...pick(r, ["month", "daysInMonth", "inProgress", "holidays"]), people: r.rows.map((x) => ({ ...pick(x, ["id", "name", "code", "designation", "status"]), ...(x.totals as Row), late_on: x.late, no_punch_out_on: x.missedOut })) };
    },
  },
  {
    name: "list_staff", title: "List staff", app: "hr", readOnly: true,
    description: "Everyone in HR with designation, department, joining date and monthly salary. For HR managers.",
    input: S.obj({ include_left: S.bool("Include people who have left (default false)") }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(staffRoute.GET, "/api/hr/staff")) as { staff: Row[] };
      return r.staff.filter((e) => a.include_left || e.status === "active").map((e) => ({ ...pick(e, ["id", "code", "name", "phone", "designation", "department", "status", "joinedOn", "today"]), monthly_salary_rupees: rupees(Number(e.monthly)), url: `${ctx.origin}/hr/staff/${e.id}` }));
    },
  },
  {
    name: "get_staff_member", title: "Get a staff member", app: "hr", readOnly: true,
    description: "One person's profile, salary, leave balances, recent leave, advances and payslips. For HR managers. PAN, Aadhaar, PF and bank details aren't included.",
    input: S.obj({ staff: S.str(WHO) }, ["staff"]),
    run: async (ctx, a) => {
      const { id } = await person(ctx, a.staff);
      const r = must(await ctx.call(personRoute.GET, `/api/hr/staff/${id}`, { params: { id } })) as { employee: Row; balances: Row[]; leaves: Row[]; advances: Row[]; payslips: Row[] };
      const types = (await meta(ctx)).settings.leaveTypes;
      return money({ ...pick(r.employee, ["id", "code", "name", "phone", "email", "designation", "department", "gender", "dob", "joinedOn", "leftOn", "status", "payMode", "salary", "notes"]), balances: r.balances,
        leaves: r.leaves.map((l) => leaveOut({ ...l, typeName: types.find((t) => t.id === l.typeId)?.name })), advances: r.advances.map((x) => pick(x, ["kind", "amount", "monthlyCut", "recovered", "givenOn", "note", "status"])),
        payslips: r.payslips, url: `${ctx.origin}/hr/staff/${id}` }, ["salary", "amount", "monthlyCut", "recovered", "net"]);
    },
  },
  {
    name: "mark_attendance", title: "Mark attendance", app: "hr", readOnly: false,
    description: "Set someone's attendance for a day by hand, replacing what was there. For HR managers.",
    input: S.obj({ staff: S.str(WHO), date: S.str("YYYY-MM-DD, today or earlier"), status: S.str("What the day was", { enum: ["present", "half", "absent"] }), in_time: S.str("In time HH:MM (24-hour)"), out_time: S.str("Out time HH:MM (24-hour)"), note: S.str("Why") }, ["staff", "date", "status"]),
    run: async (ctx, a) => {
      const p = await person(ctx, a.staff);
      if (str(a.date) > today()) throw new ToolError("That day hasn't come yet");
      const r = must(await ctx.call(attendanceRoute.POST, "/api/hr/attendance", { method: "POST", body: { employeeId: p.id, date: str(a.date), status: str(a.status), inTime: str(a.in_time) || undefined, outTime: str(a.out_time) || undefined, note: str(a.note) || undefined } })) as { attendance: Row };
      return { marked: true, name: p.name, ...r.attendance };
    },
  },
  {
    name: "list_leave", title: "List leave", app: "hr", readOnly: true,
    description: "Leave requests: the person's own, or everyone's for HR managers.",
    input: S.obj({ status: S.str("Only this status", { enum: ["pending", "approved", "rejected", "cancelled"] }), staff: S.str(`${WHO} (HR managers)`) }),
    run: async (ctx, a) => {
      const employeeId = str(a.staff) ? (await person(ctx, a.staff)).id : undefined;
      const r = must(await ctx.call(leaveRoute.GET, "/api/hr/leave", { query: { status: str(a.status), employeeId } })) as { leaves: Row[] };
      return r.leaves.slice(0, 200).map(leaveOut);
    },
  },
  {
    name: "request_leave", title: "Ask for leave", app: "hr", readOnly: false,
    description: "Ask for leave for the person themselves; HR managers are notified. An HR manager can name someone else, and that leave is approved straight away. Balances and leave types are in my_hr.",
    input: S.obj({ type: S.str("Kind of leave, by name or id"), from: S.str("First day YYYY-MM-DD"), to: S.str("Last day YYYY-MM-DD (default the same day)"), half_day: S.bool("Only half of the first day"), reason: S.str("Reason"), staff: S.str(`${WHO}, to record it for them (HR managers)`) }, ["type", "from"]),
    run: async (ctx, a) => {
      const m = await meta(ctx);
      if (str(a.staff) && m.role !== "manager") throw new ToolError("Only HR managers can record leave for someone else");
      const r = must(await ctx.call(leaveRoute.POST, "/api/hr/leave", { method: "POST", body: { typeId: byName(m.settings.leaveTypes, str(a.type), "kind of leave").id, fromDate: str(a.from), toDate: str(a.to) || undefined, half: !!a.half_day, reason: str(a.reason),
        employeeId: str(a.staff) ? byName(m.staff, str(a.staff), "staff member").id : undefined } })) as { leave: Row };
      return { requested: true, ...leaveOut(r.leave) };
    },
  },
  {
    name: "decide_leave", title: "Decide a leave request", app: "hr", readOnly: false,
    description: "Approve or reject a leave request (HR managers), or cancel the person's own while it's waiting. They're told in the app.",
    input: S.obj({ leave_id: S.str("The leave request's id"), decision: S.str("What to do", { enum: ["approved", "rejected", "cancelled"] }) }, ["leave_id", "decision"]),
    run: async (ctx, a) => {
      const id = str(a.leave_id);
      return leaveOut((must(await ctx.call(leaveOneRoute.PATCH, `/api/hr/leave/${id}`, { method: "PATCH", params: { id }, body: { status: str(a.decision) } })) as { leave: Row }).leave);
    },
  },
  {
    name: "payroll_summary", title: "Payroll", app: "hr", readOnly: true,
    description: "Monthly payroll runs with totals; give a month to see each person's pay. For HR managers. Payroll is worked out, locked and paid in the app.",
    input: S.obj({ month: S.str("YYYY-MM, to list each person's pay for that month") }),
    run: async (ctx, a) => {
      const { runs } = must(await ctx.call(payrollRoute.GET, "/api/hr/payroll")) as { runs: (Row & { totals: Row })[] };
      const out = (r: Row & { totals: Row }) => { const { staff, ...amounts } = r.totals; return { ...pick(r, ["id", "month", "status", "finalisedAt", "paidAt"]), staff, ...(money(amounts, Object.keys(amounts)) as Row), url: `${ctx.origin}/hr/payroll/${r.id}` }; };
      if (!str(a.month)) return runs.slice(0, 24).map(out);
      const run = runs.find((r) => r.month === str(a.month));
      if (!run) throw new ToolError(`No payroll for ${str(a.month)} yet`);
      const id = String(run.id), d = must(await ctx.call(payRunRoute.GET, `/api/hr/payroll/${id}`, { params: { id } })) as { slips: Parameters<typeof slipOut>[0][] };
      return { ...out(run), payslips: d.slips.map(slipOut) };
    },
  },
  {
    name: "get_payslip", title: "Get a payslip", app: "hr", readOnly: true,
    description: "One payslip with its earnings and deductions: the person's own once the month is locked, or anyone's for HR managers. Ids are in my_hr.",
    input: S.obj({ payslip_id: S.str("The payslip's id") }, ["payslip_id"]),
    run: async (ctx, a) => {
      const id = str(a.payslip_id);
      const r = must(await ctx.call(payslipRoute.GET, `/api/hr/payslip/${id}`, { params: { id } })) as { slip: Parameters<typeof slipOut>[0]; run: Row };
      return { ...slipOut(r.slip), status: r.run.status, url: `${ctx.origin}/hr/payslip/${id}` };
    },
  },
];
