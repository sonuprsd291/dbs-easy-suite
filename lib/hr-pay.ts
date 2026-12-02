/**
 * DBS Easy HR: the salary maths. Pure functions (no database), so they are easy to test.
 *
 * Money is in paise (integers). A month's pay is the monthly salary × paid days ÷ days in the month,
 * plus overtime and any extras, less PF, ESI, professional tax, TDS and advance recoveries.
 * Statutory rates are the common defaults; every one can be switched off or changed in HR settings.
 */

export type Gender = "male" | "female" | "other" | null;
export type Component = { name: string; amount: number };
export type Salary = { basic: number; hra: number; allowances: Component[] };

export type PfRule = { on: boolean; rate: number; employerRate: number; capped: boolean; capWage: number };
export type EsiRule = { on: boolean; rate: number; employerRate: number; limit: number };
export type Statutory = { pf: PfRule; esi: EsiRule; ptState: string };

export const DEFAULT_STATUTORY: Statutory = {
  pf: { on: true, rate: 12, employerRate: 12, capped: true, capWage: 15000_00 },
  esi: { on: true, rate: 0.75, employerRate: 3.25, limit: 21000_00 },
  ptState: "none",
};

/** Professional tax by state: monthly slabs on the month's gross (₹). Rules change; HR settings shows the source. */
type Slab = { upTo: number | null; tax: number };
export const PT_STATES: Record<string, { name: string; slabs: Slab[]; feb?: number; womenFreeUpTo?: number }> = {
  none: { name: "No professional tax", slabs: [{ upTo: null, tax: 0 }] },
  MH: { name: "Maharashtra", slabs: [{ upTo: 7500, tax: 0 }, { upTo: 10000, tax: 175 }, { upTo: null, tax: 200 }], feb: 300, womenFreeUpTo: 25000 },
  KA: { name: "Karnataka", slabs: [{ upTo: 24999, tax: 0 }, { upTo: null, tax: 200 }], feb: 300 },
  WB: { name: "West Bengal", slabs: [{ upTo: 10000, tax: 0 }, { upTo: 15000, tax: 110 }, { upTo: 25000, tax: 130 }, { upTo: 40000, tax: 150 }, { upTo: null, tax: 200 }] },
  TS: { name: "Telangana", slabs: [{ upTo: 15000, tax: 0 }, { upTo: 20000, tax: 150 }, { upTo: null, tax: 200 }] },
  AP: { name: "Andhra Pradesh", slabs: [{ upTo: 15000, tax: 0 }, { upTo: 20000, tax: 150 }, { upTo: null, tax: 200 }] },
  GJ: { name: "Gujarat", slabs: [{ upTo: 11999, tax: 0 }, { upTo: null, tax: 200 }] },
  AS: { name: "Assam", slabs: [{ upTo: 10000, tax: 0 }, { upTo: 14999, tax: 150 }, { upTo: 24999, tax: 180 }, { upTo: null, tax: 208 }] },
  OD: { name: "Odisha", slabs: [{ upTo: 13304, tax: 0 }, { upTo: 25000, tax: 125 }, { upTo: null, tax: 200 }], feb: 300 },
  MP: { name: "Madhya Pradesh", slabs: [{ upTo: 18750, tax: 0 }, { upTo: 25000, tax: 125 }, { upTo: 33333, tax: 167 }, { upTo: null, tax: 208 }], feb: 212 },
};

const r100 = (p: number) => Math.round(p / 100) * 100; // to whole rupees
export const monthlyGross = (s: Salary) => s.basic + s.hra + s.allowances.reduce((t, a) => t + a.amount, 0);

/** Professional tax for one month's gross (paise). */
export function professionalTax(state: string, grossPaise: number, month: number, gender: Gender): number {
  const st = PT_STATES[state] ?? PT_STATES.none;
  const rupees = grossPaise / 100;
  if (st.womenFreeUpTo && gender === "female" && rupees <= st.womenFreeUpTo) return 0;
  const slab = st.slabs.find((s) => s.upTo === null || rupees <= s.upTo) ?? st.slabs[st.slabs.length - 1];
  const top = slab === st.slabs[st.slabs.length - 1];
  return (top && st.feb && month === 2 ? st.feb : slab.tax) * 100;
}

export type DayKind = "present" | "half" | "absent" | "leave" | "unpaid" | "holiday" | "weekoff" | "notjoined";

export type PayInput = {
  salary: Salary;
  gender: Gender;
  /** 1–12 */
  month: number;
  /** How each day of the month counted */
  days: DayKind[];
  otMinutes: number;
  otEligible: boolean;
  /** Overtime pay per hour; 0 = worked out from salary and shift hours */
  otRate: number;
  otMultiplier: number;
  shiftHours: number;
  pfOn: boolean; esiOn: boolean; ptOn: boolean;
  tds: number;
  /** Advance / loan instalments to take back this month */
  recoveries: { id: string; label: string; amount: number }[];
  /** One-off extra pay (bonus, arrears) and deductions typed in on the payroll */
  extras: Component[];
  otherDeductions: Component[];
  rules: Statutory;
};

export type PayLine = { name: string; amount: number; ref?: string };
export type PayResult = {
  daysInMonth: number; paidDays: number; lopDays: number; presentDays: number; leaveDays: number; offDays: number;
  earnings: PayLine[]; deductions: PayLine[]; employer: PayLine[];
  gross: number; totalDeductions: number; net: number; employerCost: number;
};

export function computePay(i: PayInput): PayResult {
  const D = i.days.length;
  let lop = 0, present = 0, leave = 0, off = 0;
  for (const d of i.days) {
    if (d === "present") present++;
    else if (d === "half") { present += 0.5; lop += 0.5; }
    else if (d === "leave") leave++;
    else if (d === "holiday" || d === "weekoff") off++;
    else lop++; // absent, unpaid leave, before joining / after leaving
  }
  const paid = Math.max(0, D - lop);
  const part = (amount: number) => (D ? r100((amount * paid) / D) : 0);

  const earnings: PayLine[] = [];
  const basic = part(i.salary.basic), hra = part(i.salary.hra);
  if (basic) earnings.push({ name: "Basic", amount: basic });
  if (hra) earnings.push({ name: "HRA", amount: hra });
  for (const a of i.salary.allowances) { const v = part(a.amount); if (v) earnings.push({ name: a.name || "Allowance", amount: v }); }
  if (i.otEligible && i.otMinutes > 0) {
    const hourly = i.otRate || (D && i.shiftHours ? monthlyGross(i.salary) / D / i.shiftHours : 0);
    const ot = r100((hourly * i.otMultiplier * i.otMinutes) / 60);
    if (ot) earnings.push({ name: `Overtime (${Math.floor(i.otMinutes / 60)}h ${i.otMinutes % 60}m)`, amount: ot });
  }
  for (const x of i.extras) if (x.amount > 0) earnings.push({ name: x.name || "Extra", amount: r100(x.amount) });
  const gross = earnings.reduce((t, e) => t + e.amount, 0);

  const deductions: PayLine[] = [], employer: PayLine[] = [];
  const { pf, esi } = i.rules;
  if (pf.on && i.pfOn && basic) {
    const wage = pf.capped ? Math.min(basic, pf.capWage) : basic;
    deductions.push({ name: "PF", amount: r100((wage * pf.rate) / 100) });
    employer.push({ name: "Employer PF", amount: r100((wage * pf.employerRate) / 100) });
  }
  // ESI applies while the full monthly salary is within the limit
  if (esi.on && i.esiOn && monthlyGross(i.salary) <= esi.limit && gross) {
    deductions.push({ name: "ESI", amount: Math.ceil((gross * esi.rate) / 100 / 100) * 100 });
    employer.push({ name: "Employer ESI", amount: Math.ceil((gross * esi.employerRate) / 100 / 100) * 100 });
  }
  if (i.ptOn) { const pt = professionalTax(i.rules.ptState, gross, i.month, i.gender); if (pt) deductions.push({ name: "Professional tax", amount: pt }); }
  if (i.tds > 0) deductions.push({ name: "TDS", amount: r100(i.tds) });
  for (const x of i.otherDeductions) if (x.amount > 0) deductions.push({ name: x.name || "Deduction", amount: r100(x.amount) });
  // Advances come off last, and never take pay below zero
  let room = gross - deductions.reduce((t, d) => t + d.amount, 0);
  for (const r of i.recoveries) {
    const amt = Math.max(0, Math.min(r.amount, room));
    if (amt) { deductions.push({ name: r.label, amount: amt, ref: r.id }); room -= amt; }
  }
  const totalDeductions = deductions.reduce((t, d) => t + d.amount, 0);
  const employerCost = gross + employer.reduce((t, e) => t + e.amount, 0);
  return { daysInMonth: D, paidDays: paid, lopDays: lop, presentDays: present, leaveDays: leave, offDays: off, earnings, deductions, employer, gross, totalDeductions, net: gross - totalDeductions, employerCost };
}

// ── attendance from punches ──────────────────────────────────────────────────

/** Minutes since midnight for "HH:MM". */
export const hm = (s: string) => { const [h, m] = s.split(":").map(Number); return (h || 0) * 60 + (m || 0); };
export const shiftMinutes = (start: string, end: string) => { const d = hm(end) - hm(start); return d > 0 ? d : d + 1440; };

/** Late minutes, worked minutes, overtime and whether it's a half day, from punch times given as IST minutes since midnight. */
export function judgeDay(shift: { start: string; end: string; grace: number; halfDayHours: number }, inMin: number, outMin: number | null) {
  const start = hm(shift.start), len = shiftMinutes(shift.start, shift.end);
  const late = Math.max(0, inMin - start - shift.grace);
  if (outMin === null) return { late, work: 0, ot: 0, half: false };
  let work = outMin - inMin; if (work < 0) work += 1440;
  const ot = work - len >= 30 ? work - len : 0; // under half an hour extra isn't overtime
  return { late, work, ot, half: work < shift.halfDayHours * 60 };
}

/** Distance in metres between two points (for "punch only at the shop"). */
export function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(x)));
}

/** Working days a leave takes, leaving out weekly offs and holidays; a half day counts 0.5. */
export function leaveDays(from: string, to: string, half: boolean, isOff: (iso: string) => boolean): number {
  if (half) return isOff(from) ? 0 : 0.5;
  let n = 0;
  for (let d = new Date(from + "T00:00:00Z"); d <= new Date(to + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) if (!isOff(d.toISOString().slice(0, 10))) n++;
  return n;
}
