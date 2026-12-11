/** DBS Easy HR: guards and input checks shared by the API routes. */
import { NextRequest, NextResponse } from "next/server";
import db, { toPublicUser, type PublicUser } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { userHasApp } from "@/lib/apps";
import { enabledModules } from "@/lib/licence";
import { notify } from "@/lib/notifications";
import { PT_STATES, type Component, type Salary } from "@/lib/hr-pay";
import { hrSettings, leave, netKey, staff, type Employee, type EmployeeInput, type HrSettings, type Leave } from "@/lib/hr-db";

export type HrRole = "manager" | "member";
export const hrRole = (u: Pick<PublicUser, "role" | "appRoles">): HrRole => (u.role === "admin" || u.appRoles?.hr === "manager" ? "manager" : "member");
export const hrOn = () => enabledModules().includes("hr");

/** Signed in with HR. `need: "manage"` = HR managers and admins only. */
export function requireHr(req: NextRequest, need: "read" | "manage" = "read"): { user: PublicUser; role: HrRole } | { error: NextResponse } {
  const auth = requireUser(req);
  if ("error" in auth) return auth;
  if (!hrOn()) return { error: NextResponse.json({ error: "HR is switched off" }, { status: 404 }) };
  if (!userHasApp(auth.user, "hr")) return { error: NextResponse.json({ error: "You don't have access to HR" }, { status: 403 }) };
  const role = hrRole(auth.user);
  if (need === "manage" && role !== "manager") return { error: NextResponse.json({ error: "Only HR managers can do that" }, { status: 403 }) };
  return { user: auth.user, role };
}

export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
export const notFound = () => bad("Not found", 404);
export const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + "T00:00:00Z")) && new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v;
export const isMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
/** Rupees (number or "12,500") → paise; NaN when not a sensible amount */
export const paise = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[₹,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 && n < 1e8 ? Math.round(n * 100) : NaN;
};

/** HR managers and admins, to tell about leave requests. */
export const hrManagers = () => db.user.findAll().filter((u) => u.active).map(toPublicUser).filter((u) => userHasApp(u, "hr") && hrRole(u) === "manager").map((u) => u.id);

/** Staff details from a request body (amounts in rupees). `partial` for PATCH. */
export function cleanEmployee(b: Record<string, unknown>, partial = false): { error: string } | { value: Partial<EmployeeInput> } {
  const v: Partial<EmployeeInput> = {};
  if (b.name !== undefined || !partial) { const n = str(b.name, 120); if (!n) return { error: "Give their name" }; v.name = n; }
  for (const [k, max] of [["code", 30], ["phone", 30], ["email", 160], ["designation", 80], ["department", 80], ["pan", 10], ["uan", 20], ["esicNo", 20], ["bankName", 80], ["bankAccount", 30], ["ifsc", 11], ["notes", 2000]] as const)
    if (b[k] !== undefined) (v as Record<string, unknown>)[k] = str(b[k], max) || null;
  if (v.pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(v.pan)) return { error: "PAN should look like ABCDE1234F" };
  if (v.pan) v.pan = v.pan.toUpperCase();
  if (v.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(v.ifsc)) return { error: "IFSC should look like HDFC0001234" };
  if (v.ifsc) v.ifsc = v.ifsc.toUpperCase();
  if (b.aadhaarLast4 !== undefined) { const a = str(b.aadhaarLast4, 20)?.replace(/\D/g, "").slice(-4) || null; if (a && a.length !== 4) return { error: "Enter the last 4 digits of Aadhaar" }; v.aadhaarLast4 = a; }
  if (b.gender !== undefined) v.gender = ["male", "female", "other"].includes(b.gender as string) ? (b.gender as Employee["gender"]) : null;
  for (const k of ["dob", "joinedOn", "leftOn"] as const) if (b[k] !== undefined) { if (b[k] && !isDate(b[k])) return { error: "Dates must be valid" }; v[k] = (b[k] as string) || null; }
  if (b.status !== undefined) v.status = b.status === "left" ? "left" : "active";
  if (b.payMode !== undefined) v.payMode = ["bank", "cash", "upi"].includes(b.payMode as string) ? (b.payMode as Employee["payMode"]) : "bank";
  if (b.shiftId !== undefined) v.shiftId = hrSettings().shifts.some((s) => s.id === b.shiftId) ? (b.shiftId as string) : null;
  if (b.weeklyOff !== undefined) v.weeklyOff = Array.isArray(b.weeklyOff) ? [...new Set(b.weeklyOff.map(Number).filter((d) => d >= 0 && d <= 6))] : null;
  if (b.userId !== undefined) {
    if (b.userId && !db.user.findById(String(b.userId))) return { error: "That team member doesn't exist" };
    v.userId = b.userId ? String(b.userId) : null;
  }
  for (const k of ["track", "pfOn", "esiOn", "ptOn", "otEligible"] as const) if (b[k] !== undefined) v[k] = !!b[k];
  for (const k of ["tdsMonthly", "otRate"] as const) if (b[k] !== undefined) { const p = paise(b[k] || 0); if (isNaN(p)) return { error: "Amounts must be numbers" }; v[k] = p; }
  if (b.salary !== undefined) {
    const s = b.salary as Record<string, unknown>;
    const basic = paise(s?.basic || 0), hra = paise(s?.hra || 0);
    if (isNaN(basic) || isNaN(hra)) return { error: "Salary amounts must be numbers" };
    const allowances: Component[] = [];
    for (const a of Array.isArray(s?.allowances) ? (s.allowances as Record<string, unknown>[]).slice(0, 12) : []) {
      const amt = paise(a?.amount || 0); if (isNaN(amt)) return { error: "Salary amounts must be numbers" };
      if (amt) allowances.push({ name: str(a?.name, 60) || "Allowance", amount: amt });
    }
    v.salary = { basic, hra, allowances } satisfies Salary;
  }
  if (v.leftOn && v.joinedOn && v.leftOn < v.joinedOn) return { error: "Leaving date is before joining" };
  return { value: v };
}

/** What a manager sees about someone; members only see themselves without salary internals hidden. */
export const shapeEmployee = (e: Employee, full: boolean) => (full ? e : { ...e, salary: e.salary, punchToken: "", notes: null });

/** HR settings from a request body (rupees → paise for statutory wages). */
export function cleanSettings(b: Record<string, unknown>, cur: HrSettings): { error: string } | { value: HrSettings } {
  const v: HrSettings = { ...cur };
  const hhmm = (x: unknown) => typeof x === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
  if (Array.isArray(b.shifts)) {
    const shifts = (b.shifts as Record<string, unknown>[]).slice(0, 20).map((s, i) => ({
      id: str(s.id, 40) || `shift${i + 1}`, name: str(s.name, 40) || `Shift ${i + 1}`, start: String(s.start), end: String(s.end),
      grace: Math.max(0, Math.min(120, Math.round(Number(s.grace) || 0))), halfDayHours: Math.max(1, Math.min(12, Number(s.halfDayHours) || 4)),
    }));
    if (!shifts.length || shifts.some((s) => !hhmm(s.start) || !hhmm(s.end))) return { error: "Shift times must look like 09:30" };
    v.shifts = shifts;
  }
  if (Array.isArray(b.weeklyOff)) v.weeklyOff = [...new Set((b.weeklyOff as unknown[]).map(Number).filter((d) => d >= 0 && d <= 6))];
  if (Array.isArray(b.leaveTypes)) {
    const lt = (b.leaveTypes as Record<string, unknown>[]).slice(0, 15).map((t, i) => ({
      id: str(t.id, 40) || `leave${i + 1}`, name: str(t.name, 40) || `Leave ${i + 1}`, perYear: Math.max(0, Math.min(365, Number(t.perYear) || 0)), paid: t.paid !== false,
    }));
    if (!lt.length) return { error: "Keep at least one kind of leave" };
    v.leaveTypes = lt;
  }
  if (Array.isArray(b.holidays)) {
    const h = (b.holidays as Record<string, unknown>[]).slice(0, 60).filter((x) => isDate(x.date)).map((x) => ({ date: x.date as string, name: str(x.name, 60) || "Holiday" }));
    v.holidays = h.sort((a, c) => a.date.localeCompare(c.date));
  }
  if (Array.isArray(b.sites)) {
    const sites = (b.sites as Record<string, unknown>[]).slice(0, 20).map((s, i) => ({
      id: str(s.id, 40) || `site${i + 1}`, name: str(s.name, 60) || `Place ${i + 1}`, lat: Number(s.lat), lng: Number(s.lng), radius: Math.max(50, Math.min(5000, Math.round(Number(s.radius) || 200))),
    }));
    if (sites.some((s) => !(Math.abs(s.lat) <= 90 && Math.abs(s.lng) <= 180) || (!s.lat && !s.lng))) return { error: "Set each workplace's location" };
    v.sites = sites;
  }
  if (b.selfie !== undefined) v.selfie = !!b.selfie;
  if (b.onSite !== undefined) v.onSite = !!b.onSite;
  if (b.wifiOnly !== undefined) v.wifiOnly = !!b.wifiOnly;
  if (Array.isArray(b.networks)) {
    const nets = (b.networks as Record<string, unknown>[]).slice(0, 20).map((n, i) => ({ id: str(n.id, 40) || `net${i + 1}`, name: str(n.name, 60) || `Office ${i + 1}`, ip: str(n.ip, 60) ?? "" }));
    const badNet = nets.find((n) => !netKey(n.ip));
    if (badNet) return { error: `"${badNet.ip || badNet.name}" isn't an internet address` };
    v.networks = nets;
  }
  if (v.wifiOnly && !v.networks.length) return { error: "Add the office Wi-Fi first, then turn this on" };
  if (b.otMultiplier !== undefined) v.otMultiplier = [1, 1.5, 2].includes(Number(b.otMultiplier)) ? Number(b.otMultiplier) : 1;
  if (b.statutory && typeof b.statutory === "object") {
    const s = b.statutory as Record<string, Record<string, unknown> | string>;
    const pf = (s.pf ?? {}) as Record<string, unknown>, esi = (s.esi ?? {}) as Record<string, unknown>;
    const capWage = paise(pf.capWage ?? cur.statutory.pf.capWage / 100), limit = paise(esi.limit ?? cur.statutory.esi.limit / 100);
    if (isNaN(capWage) || isNaN(limit)) return { error: "Amounts must be numbers" };
    const pct = (x: unknown, d: number) => { const n = Number(x); return Number.isFinite(n) && n >= 0 && n <= 50 ? n : d; };
    v.statutory = {
      pf: { on: pf.on !== undefined ? !!pf.on : cur.statutory.pf.on, rate: pct(pf.rate, cur.statutory.pf.rate), employerRate: pct(pf.employerRate, cur.statutory.pf.employerRate), capped: pf.capped !== undefined ? !!pf.capped : cur.statutory.pf.capped, capWage },
      esi: { on: esi.on !== undefined ? !!esi.on : cur.statutory.esi.on, rate: pct(esi.rate, cur.statutory.esi.rate), employerRate: pct(esi.employerRate, cur.statutory.esi.employerRate), limit },
      ptState: typeof s.ptState === "string" && PT_STATES[s.ptState] ? s.ptState : cur.statutory.ptState,
    };
  }
  return { value: v };
}

/** Tell HR managers about a new leave request; tell the person when it's decided. */
export function tellLeave(l: Leave, kind: "new" | "decided", byId?: string | null) {
  const e = staff.get(l.employeeId); if (!e) return;
  const when = l.fromDate === l.toDate ? fmt(l.fromDate) : `${fmt(l.fromDate)} – ${fmt(l.toDate)}`;
  const type = hrSettings().leaveTypes.find((t) => t.id === l.typeId)?.name ?? "Leave";
  if (kind === "new") void notify(hrManagers(), { kind: "task", title: `${e.name} asked for ${type.toLowerCase()}`, body: `${when}${l.half ? " (half day)" : ""}${l.reason ? ` · ${l.reason}` : ""}`, url: "/hr/leave", group: "hr-leave" }, byId);
  else if (e.userId) void notify([e.userId], { kind: "task", title: `Your ${type.toLowerCase()} was ${l.status}`, body: when, url: "/hr/me" }, byId);
}
const fmt = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * Leave request fields from a body, checked against the calendar and their other leave.
 * `ownRequest`: someone asking for themselves can't ask for more than they have left (a manager recording leave can).
 */
export function checkLeave(b: Record<string, unknown>, employeeId: string, ownRequest = true): { error: string } | { value: { typeId: string; fromDate: string; toDate: string; half: boolean; reason: string | null } } {
  const s = hrSettings();
  const type = s.leaveTypes.find((t) => t.id === b.typeId);
  if (!type) return { error: "Pick a kind of leave" };
  if (!isDate(b.fromDate)) return { error: "Pick the first day" };
  const toDate = b.half ? b.fromDate : isDate(b.toDate) ? b.toDate : b.fromDate;
  if (toDate < b.fromDate) return { error: "The last day is before the first" };
  if ((Date.parse(toDate) - Date.parse(b.fromDate)) / 864e5 > 90) return { error: "Leave can be up to 90 days at a time" };
  if (leave.overlaps(employeeId, b.fromDate, toDate)) return { error: "There's already leave on those days" };
  const days = leave.daysFor(employeeId, b.fromDate, toDate, !!b.half);
  if (!days) return { error: "Those days are already off (weekly off or holiday)" };
  if (ownRequest && type.perYear) {
    const bal = leave.balances(employeeId, b.fromDate.slice(0, 4)).find((x) => x.id === type.id);
    const avail = bal?.available ?? 0;
    if (days > avail) return { error: avail ? `You have ${avail} day${avail === 1 ? "" : "s"} of ${type.name.toLowerCase()} left${bal?.pending ? " (counting requests waiting)" : ""}. Ask for ${avail} or fewer, or pick unpaid leave.` : `No ${type.name.toLowerCase()} left this year${bal?.pending ? " after the requests waiting" : ""}. Pick another kind of leave.` };
  }
  return { value: { typeId: String(b.typeId), fromDate: b.fromDate, toDate, half: !!b.half, reason: typeof b.reason === "string" ? b.reason.trim().slice(0, 300) || null : null } };
}

/** The business name for payslips (from Billing settings when set). */
export const companyName = () => {
  const name = db.settings.get("inv.name"), address = db.settings.get("inv.address");
  return { name: name || db.settings.get("brand.name") || "Payslip", address: name ? address || null : null };
};
