/**
 * DBS Easy HR: staff, attendance, leave, advances and payroll.
 *
 * Own tables, created on first use. Staff are HR records of their own: a helper or technician needn't be a user
 * of the suite (they punch in from a private phone link). When someone is also a user, `userId` links the two so
 * they can use HR inside the app. Dates are India time (IST). Money is paise.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createId } from "@paralleldrive/cuid2";
import db, { getDb, UPLOAD_DIR } from "@/lib/db";
import { DEFAULT_STATUTORY, computePay, hm, judgeDay, leaveDays, metres, shiftMinutes, type DayKind, type Gender, type PayResult, type Salary, type Statutory, type Component } from "@/lib/hr-pay";

// ── settings ─────────────────────────────────────────────────────────────────

export type Shift = { id: string; name: string; start: string; end: string; grace: number; halfDayHours: number };
export type LeaveType = { id: string; name: string; perYear: number; paid: boolean };
export type Holiday = { date: string; name: string };
export type Site = { id: string; name: string; lat: number; lng: number; radius: number };
/** An office internet connection, by its public address (IPv6: the /64 network the office router hands out) */
export type Network = { id: string; name: string; ip: string };
export type HrSettings = {
  shifts: Shift[]; weeklyOff: number[]; leaveTypes: LeaveType[]; holidays: Holiday[]; sites: Site[];
  selfie: boolean; onSite: boolean; wifiOnly: boolean; networks: Network[]; otMultiplier: number; statutory: Statutory;
};

export const DEFAULT_SETTINGS: HrSettings = {
  shifts: [{ id: "general", name: "General", start: "09:30", end: "18:30", grace: 10, halfDayHours: 4 }],
  weeklyOff: [0],
  leaveTypes: [
    { id: "cl", name: "Casual leave", perYear: 12, paid: true },
    { id: "sl", name: "Sick leave", perYear: 6, paid: true },
    { id: "lop", name: "Unpaid leave", perYear: 0, paid: false },
  ],
  holidays: [], sites: [], selfie: true, onSite: false, wifiOnly: false, networks: [], otMultiplier: 1, statutory: DEFAULT_STATUTORY,
};

export function hrSettings(): HrSettings {
  try {
    const raw = JSON.parse(db.settings.get("hr.settings") || "{}");
    const s = { ...DEFAULT_SETTINGS, ...raw } as HrSettings;
    s.statutory = { ...DEFAULT_STATUTORY, ...(raw.statutory ?? {}), pf: { ...DEFAULT_STATUTORY.pf, ...(raw.statutory?.pf ?? {}) }, esi: { ...DEFAULT_STATUTORY.esi, ...(raw.statutory?.esi ?? {}) } };
    if (!s.shifts?.length) s.shifts = DEFAULT_SETTINGS.shifts;
    if (!s.leaveTypes?.length) s.leaveTypes = DEFAULT_SETTINGS.leaveTypes;
    return s;
  } catch { return DEFAULT_SETTINGS; }
}
export const saveHrSettings = (s: HrSettings) => db.settings.set("hr.settings", JSON.stringify(s));

// ── time (IST) ───────────────────────────────────────────────────────────────

const IST = 330 * 60000;
export const istNow = () => new Date(Date.now() + IST);
export const todayIst = () => istNow().toISOString().slice(0, 10);
/** IST minutes since midnight of an ISO instant */
export const istMinutes = (iso: string) => { const d = new Date(Date.parse(iso) + IST); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
export const monthDays = (month: string) => { const [y, m] = month.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const dayOfWeek = (iso: string) => new Date(iso + "T00:00:00Z").getUTCDay();

// ── types ────────────────────────────────────────────────────────────────────

export type Employee = {
  id: string; code: string | null; name: string; phone: string | null; email: string | null; userId: string | null;
  designation: string | null; department: string | null; gender: Gender; dob: string | null; joinedOn: string | null; leftOn: string | null;
  status: "active" | "left"; shiftId: string | null; weeklyOff: number[] | null; track: boolean; punchToken: string;
  pan: string | null; aadhaarLast4: string | null; uan: string | null; esicNo: string | null;
  bankName: string | null; bankAccount: string | null; ifsc: string | null; payMode: "bank" | "cash" | "upi";
  salary: Salary; pfOn: boolean; esiOn: boolean; ptOn: boolean; tdsMonthly: number; otEligible: boolean; otRate: number;
  notes: string | null; createdAt: string; updatedAt: string;
};
export type DayStatus = "present" | "half" | "absent" | "leave" | "holiday" | "weekoff";
export type Attendance = {
  id: string; employeeId: string; date: string; status: DayStatus; inAt: string | null; outAt: string | null;
  inLat: number | null; inLng: number | null; outLat: number | null; outLng: number | null; inPhoto: string | null; outPhoto: string | null;
  site: string | null; lateMins: number; workMins: number; otMins: number; source: "punch" | "manual"; note: string | null; editedBy: string | null; updatedAt: string;
};
export type Leave = {
  id: string; employeeId: string; typeId: string; fromDate: string; toDate: string; half: boolean; days: number; reason: string | null;
  status: "pending" | "approved" | "rejected" | "cancelled"; decidedBy: string | null; decidedAt: string | null; createdBy: string | null; createdAt: string;
};
export type Advance = {
  id: string; employeeId: string; kind: "advance" | "loan"; amount: number; monthlyCut: number; recovered: number; givenOn: string;
  note: string | null; status: "open" | "closed"; createdAt: string;
};
export type PayRun = {
  id: string; month: string; status: "draft" | "final" | "paid"; createdBy: string | null; createdAt: string; finalisedAt: string | null; paidAt: string | null;
  totals: { staff: number; gross: number; deductions: number; net: number; employerCost: number; pf: number; esi: number; pt: number; tds: number };
};
export type SlipData = PayResult & {
  name: string; code: string | null; designation: string | null; department: string | null; uan: string | null; esicNo: string | null; pan: string | null;
  bankName: string | null; bankAccount: string | null; ifsc: string | null; payMode: string; joinedOn: string | null;
  extras: Component[]; otherDeductions: Component[];
};
export type Payslip = { id: string; runId: string; employeeId: string; month: string; data: SlipData; net: number };

// ── tables ───────────────────────────────────────────────────────────────────

let ready = false;
export function hrDb() {
  const g = getDb();
  if (!ready) {
    g.exec(`
      CREATE TABLE IF NOT EXISTS HrEmployee (
        id TEXT PRIMARY KEY, code TEXT, name TEXT NOT NULL, phone TEXT, email TEXT, userId TEXT,
        designation TEXT, department TEXT, gender TEXT, dob TEXT, joinedOn TEXT, leftOn TEXT, status TEXT NOT NULL DEFAULT 'active',
        shiftId TEXT, weeklyOff TEXT, track INTEGER NOT NULL DEFAULT 1, punchToken TEXT NOT NULL UNIQUE,
        pan TEXT, aadhaarLast4 TEXT, uan TEXT, esicNo TEXT, bankName TEXT, bankAccount TEXT, ifsc TEXT, payMode TEXT NOT NULL DEFAULT 'bank',
        salary TEXT NOT NULL DEFAULT '{"basic":0,"hra":0,"allowances":[]}', pfOn INTEGER NOT NULL DEFAULT 1, esiOn INTEGER NOT NULL DEFAULT 1,
        ptOn INTEGER NOT NULL DEFAULT 1, tdsMonthly INTEGER NOT NULL DEFAULT 0, otEligible INTEGER NOT NULL DEFAULT 0, otRate INTEGER NOT NULL DEFAULT 0,
        notes TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_hremp_user ON HrEmployee(userId);
      CREATE TABLE IF NOT EXISTS HrAttendance (
        id TEXT PRIMARY KEY, employeeId TEXT NOT NULL REFERENCES HrEmployee(id) ON DELETE CASCADE, date TEXT NOT NULL, status TEXT NOT NULL,
        inAt TEXT, outAt TEXT, inLat REAL, inLng REAL, outLat REAL, outLng REAL, inPhoto TEXT, outPhoto TEXT, site TEXT,
        lateMins INTEGER NOT NULL DEFAULT 0, workMins INTEGER NOT NULL DEFAULT 0, otMins INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'punch', note TEXT, editedBy TEXT, updatedAt TEXT NOT NULL, UNIQUE(employeeId, date)
      );
      CREATE INDEX IF NOT EXISTS idx_hratt_date ON HrAttendance(date);
      CREATE TABLE IF NOT EXISTS HrLeave (
        id TEXT PRIMARY KEY, employeeId TEXT NOT NULL REFERENCES HrEmployee(id) ON DELETE CASCADE, typeId TEXT NOT NULL,
        fromDate TEXT NOT NULL, toDate TEXT NOT NULL, half INTEGER NOT NULL DEFAULT 0, days REAL NOT NULL, reason TEXT,
        status TEXT NOT NULL DEFAULT 'pending', decidedBy TEXT, decidedAt TEXT, createdBy TEXT, createdAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_hrleave_emp ON HrLeave(employeeId);
      CREATE TABLE IF NOT EXISTS HrAdvance (
        id TEXT PRIMARY KEY, employeeId TEXT NOT NULL REFERENCES HrEmployee(id) ON DELETE CASCADE, kind TEXT NOT NULL DEFAULT 'advance',
        amount INTEGER NOT NULL, monthlyCut INTEGER NOT NULL, recovered INTEGER NOT NULL DEFAULT 0, givenOn TEXT NOT NULL,
        note TEXT, status TEXT NOT NULL DEFAULT 'open', createdAt TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS HrPayRun (
        id TEXT PRIMARY KEY, month TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'draft', totals TEXT NOT NULL DEFAULT '{}',
        createdBy TEXT, createdAt TEXT NOT NULL, finalisedAt TEXT, paidAt TEXT
      );
      CREATE TABLE IF NOT EXISTS HrPayslip (
        id TEXT PRIMARY KEY, runId TEXT NOT NULL REFERENCES HrPayRun(id) ON DELETE CASCADE, employeeId TEXT NOT NULL,
        data TEXT NOT NULL, net INTEGER NOT NULL, UNIQUE(runId, employeeId)
      );
    `);
    // Added later: the internet address each punch came from
    const cols = (g.prepare("PRAGMA table_info(HrAttendance)").all() as { name: string }[]).map((c) => c.name);
    if (!cols.includes("inIp")) g.exec("ALTER TABLE HrAttendance ADD COLUMN inIp TEXT; ALTER TABLE HrAttendance ADD COLUMN outIp TEXT;");
    ready = true;
  }
  return g;
}

const now = () => new Date().toISOString();
const json = <T>(s: string | null, d: T): T => { try { return s ? (JSON.parse(s) as T) : d; } catch { return d; } };
type Row = Record<string, unknown>;

function empRow(r: Row): Employee {
  return {
    ...(r as unknown as Employee),
    weeklyOff: json<number[] | null>(r.weeklyOff as string | null, null), track: !!r.track,
    salary: json<Salary>(r.salary as string, { basic: 0, hra: 0, allowances: [] }),
    pfOn: !!r.pfOn, esiOn: !!r.esiOn, ptOn: !!r.ptOn, otEligible: !!r.otEligible, gender: (r.gender as Gender) ?? null,
  };
}
const attRow = (r: Row) => r as unknown as Attendance;
const leaveRow = (r: Row): Leave => ({ ...(r as unknown as Leave), half: !!r.half });
const runRow = (r: Row): PayRun => ({ ...(r as unknown as PayRun), totals: json(r.totals as string, {} as PayRun["totals"]) });

// ── staff ────────────────────────────────────────────────────────────────────

export type EmployeeInput = Omit<Employee, "id" | "punchToken" | "createdAt" | "updatedAt">;
const EMP_COLS = ["code", "name", "phone", "email", "userId", "designation", "department", "gender", "dob", "joinedOn", "leftOn", "status", "shiftId", "weeklyOff", "track",
  "pan", "aadhaarLast4", "uan", "esicNo", "bankName", "bankAccount", "ifsc", "payMode", "salary", "pfOn", "esiOn", "ptOn", "tdsMonthly", "otEligible", "otRate", "notes"] as const;
const toCol = (k: string, v: unknown) => (k === "salary" || k === "weeklyOff" ? (v == null ? null : JSON.stringify(v)) : typeof v === "boolean" ? (v ? 1 : 0) : v ?? null);

export const staff = {
  list(includeLeft = false): Employee[] {
    return (hrDb().prepare(`SELECT * FROM HrEmployee ${includeLeft ? "" : "WHERE status = 'active'"} ORDER BY name COLLATE NOCASE`).all() as Row[]).map(empRow);
  },
  get(id: string): Employee | null { const r = hrDb().prepare("SELECT * FROM HrEmployee WHERE id = ?").get(id) as Row | undefined; return r ? empRow(r) : null; },
  byToken(t: string): Employee | null {
    if (!/^[A-Za-z0-9_-]{20,}$/.test(t)) return null;
    const r = hrDb().prepare("SELECT * FROM HrEmployee WHERE punchToken = ? AND status = 'active'").get(t) as Row | undefined; return r ? empRow(r) : null;
  },
  byUser(userId: string): Employee | null { const r = hrDb().prepare("SELECT * FROM HrEmployee WHERE userId = ? AND status = 'active'").get(userId) as Row | undefined; return r ? empRow(r) : null; },
  nextCode(): string {
    const n = (hrDb().prepare("SELECT COUNT(*) AS n FROM HrEmployee").get() as { n: number }).n + 1;
    let c = `EMP${String(n).padStart(3, "0")}`, i = n;
    while (hrDb().prepare("SELECT 1 FROM HrEmployee WHERE code = ?").get(c)) c = `EMP${String(++i).padStart(3, "0")}`;
    return c;
  },
  create(v: Partial<EmployeeInput> & { name: string }): Employee {
    const id = createId(), t = now();
    const full: Row = { ...v, code: v.code || staff.nextCode(), status: v.status ?? "active", track: v.track ?? true, payMode: v.payMode ?? "bank",
      salary: v.salary ?? { basic: 0, hra: 0, allowances: [] }, pfOn: v.pfOn ?? true, esiOn: v.esiOn ?? true, ptOn: v.ptOn ?? true, tdsMonthly: v.tdsMonthly ?? 0,
      otEligible: v.otEligible ?? false, otRate: v.otRate ?? 0 };
    hrDb().prepare(`INSERT INTO HrEmployee (id, punchToken, createdAt, updatedAt, ${EMP_COLS.join(", ")}) VALUES (?,?,?,?,${EMP_COLS.map(() => "?").join(",")})`)
      .run(id, crypto.randomBytes(18).toString("base64url"), t, t, ...EMP_COLS.map((k) => toCol(k, full[k])));
    return staff.get(id)!;
  },
  update(id: string, v: Partial<EmployeeInput>): Employee | null {
    const keys = EMP_COLS.filter((k) => k in v);
    if (keys.length) hrDb().prepare(`UPDATE HrEmployee SET ${keys.map((k) => `${k} = ?`).join(", ")}, updatedAt = ? WHERE id = ?`).run(...keys.map((k) => toCol(k, (v as Row)[k])), now(), id);
    return staff.get(id);
  },
  /** A new private punch link; the old one stops working. */
  newToken(id: string) { hrDb().prepare("UPDATE HrEmployee SET punchToken = ?, updatedAt = ? WHERE id = ?").run(crypto.randomBytes(18).toString("base64url"), now(), id); return staff.get(id); },
  remove(id: string) { hrDb().prepare("DELETE FROM HrEmployee WHERE id = ?").run(id); },
  hasPayroll(id: string) { return !!hrDb().prepare("SELECT 1 FROM HrPayslip WHERE employeeId = ? LIMIT 1").get(id); },
};

export const shiftOf = (e: Pick<Employee, "shiftId">, s = hrSettings()) => s.shifts.find((x) => x.id === e.shiftId) ?? s.shifts[0];
/** Is this date a day off for them (their weekly off, or a holiday)? */
export function offKind(e: Pick<Employee, "weeklyOff">, date: string, s = hrSettings()): "holiday" | "weekoff" | null {
  if (s.holidays.some((h) => h.date === date)) return "holiday";
  return (e.weeklyOff ?? s.weeklyOff).includes(dayOfWeek(date)) ? "weekoff" : null;
}

// ── attendance ───────────────────────────────────────────────────────────────

export const attendance = {
  get(employeeId: string, date: string): Attendance | null {
    const r = hrDb().prepare("SELECT * FROM HrAttendance WHERE employeeId = ? AND date = ?").get(employeeId, date) as Row | undefined; return r ? attRow(r) : null;
  },
  forDate(date: string): Attendance[] { return (hrDb().prepare("SELECT * FROM HrAttendance WHERE date = ?").all(date) as Row[]).map(attRow); },
  range(employeeId: string, from: string, to: string): Attendance[] {
    return (hrDb().prepare("SELECT * FROM HrAttendance WHERE employeeId = ? AND date BETWEEN ? AND ? ORDER BY date").all(employeeId, from, to) as Row[]).map(attRow);
  },
  rangeAll(from: string, to: string): Attendance[] { return (hrDb().prepare("SELECT * FROM HrAttendance WHERE date BETWEEN ? AND ?").all(from, to) as Row[]).map(attRow); },
  /** Set a day by hand (a manager fixing a missed punch); punch times are kept unless replaced. */
  mark(employeeId: string, date: string, v: { status: DayStatus; inTime?: string | null; outTime?: string | null; note?: string | null }, by: string): Attendance {
    const e = staff.get(employeeId)!, sh = shiftOf(e);
    const cur = attendance.get(employeeId, date);
    const at = (hhmm: string | null | undefined, fallback: string | null) => (hhmm === undefined ? fallback : hhmm ? new Date(Date.parse(`${date}T${hhmm}:00+05:30`)).toISOString() : null);
    const inAt = at(v.inTime, cur?.inAt ?? null), outAt = at(v.outTime, cur?.outAt ?? null);
    const j = inAt ? judgeDay(sh, istMinutes(inAt), outAt ? istMinutes(outAt) : null) : { late: 0, work: 0, ot: 0, half: false };
    // Only a day worked counts its hours: marking a punched day absent or leave drops its overtime
    const worked = v.status === "present" || v.status === "half";
    const row = { status: v.status, inAt, outAt, lateMins: worked ? j.late : 0, workMins: worked ? j.work : 0, otMins: worked && e.otEligible ? j.ot : 0, note: v.note ?? cur?.note ?? null };
    if (cur) hrDb().prepare("UPDATE HrAttendance SET status=?, inAt=?, outAt=?, lateMins=?, workMins=?, otMins=?, note=?, source='manual', editedBy=?, updatedAt=? WHERE id=?")
      .run(row.status, row.inAt, row.outAt, row.lateMins, row.workMins, row.otMins, row.note, by, now(), cur.id);
    else hrDb().prepare("INSERT INTO HrAttendance (id, employeeId, date, status, inAt, outAt, lateMins, workMins, otMins, note, source, editedBy, updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,'manual',?,?)")
      .run(createId(), employeeId, date, row.status, row.inAt, row.outAt, row.lateMins, row.workMins, row.otMins, row.note, by, now());
    return attendance.get(employeeId, date)!;
  },
  clear(employeeId: string, date: string) { hrDb().prepare("DELETE FROM HrAttendance WHERE employeeId = ? AND date = ?").run(employeeId, date); },
};

/** Save a selfie (JPEG data URL, already shrunk on the phone) next to the other uploads. */
function savePhoto(dataUrl: string | undefined): string | null {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl ?? "");
  if (!m) return null;
  const buf = Buffer.from(m[1], "base64");
  if (buf.length > 400_000 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  const id = `hr-${createId()}.jpg`;
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.writeFileSync(path.join(UPLOAD_DIR, id), buf);
  return id;
}
export const photoPath = (id: string) => (/^hr-[a-z0-9]+\.jpg$/.test(id) ? path.join(UPLOAD_DIR, id) : null);

// ── office Wi-Fi ─────────────────────────────────────────────────────────────

/** A public address in comparable form: IPv4 as is; IPv6 cut to its /64 network (phones change the rest for privacy). */
export function netKey(ip: string): string | null {
  let s = ip.trim().toLowerCase();
  if (s.startsWith("::ffff:") && s.includes(".")) s = s.slice(7);
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(s)) return s.split(".").every((n) => Number(n) <= 255) ? s : null;
  if (!/^[0-9a-f:]+$/.test(s) || !s.includes(":")) return null;
  const [head, tail] = s.split("::");
  const h = head ? head.split(":") : [], tl = tail !== undefined && tail ? tail.split(":") : [];
  if (s.split("::").length > 2 || h.length + tl.length > 8) return null;
  const full = [...h, ...Array(8 - h.length - tl.length).fill("0"), ...tl];
  if (tail === undefined && full.length !== 8) return null;
  return full.slice(0, 4).map((x) => (parseInt(x || "0", 16) || 0).toString(16)).join(":") + "::/64";
}
/** Which office connection (if any) this address belongs to */
export const officeNetwork = (ip: string | null | undefined, nets = hrSettings().networks) => {
  const k = ip ? netKey(ip) : null;
  return k ? nets.find((n) => netKey(n.ip) === k) ?? null : null;
};

/**
 * The day a punch belongs to. A night shift (e.g. 22:00–06:00) that is still open from yesterday
 * is punched out against yesterday, up to 6 hours after the shift ends and before the next one starts.
 */
export function punchDay(e: Employee, s = hrSettings(), at = new Date().toISOString()): string {
  const date = todayIst();
  if (attendance.get(e.id, date)?.inAt) return date;
  const sh = shiftOf(e, s), start = hm(sh.start), end = hm(sh.end), mins = istMinutes(at);
  if (end >= start || mins > end + 360 || mins >= start) return date;
  const d = new Date(date + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - 1);
  const y = d.toISOString().slice(0, 10), prev = attendance.get(e.id, y);
  return prev?.inAt && !prev.outAt && Date.parse(at) - Date.parse(prev.inAt) < 20 * 3600_000 ? y : date;
}

export type PunchIn = { lat?: number | null; lng?: number | null; accuracy?: number | null; photo?: string };
/** Punch in, or out if already in. `ip` is the public address the phone came from. Returns the day, or why it was refused. */
export function punch(e: Employee, p: PunchIn, ip?: string | null): { error: string } | { att: Attendance; did: "in" | "out" } {
  const s = hrSettings(), t = now(), date = punchDay(e, s, t);
  const net = officeNetwork(ip, s.networks);
  if (s.wifiOnly && s.networks.length && !net) return { error: "Connect to the office Wi-Fi to punch in. Turn off mobile data if it's still not working." };
  const loc = typeof p.lat === "number" && typeof p.lng === "number" && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? { lat: p.lat, lng: p.lng } : null;
  if (s.onSite && s.sites.length) {
    if (!loc) return { error: "Turn on location to punch in" };
    const near = s.sites.map((x) => ({ x, d: metres(loc, x) })).sort((a, b) => a.d - b.d)[0];
    if (near.d > near.x.radius + Math.min(100, p.accuracy ?? 0)) return { error: `You're ${near.d >= 1000 ? `${(near.d / 1000).toFixed(1)} km` : `${near.d} m`} from ${near.x.name}. Punch in at work.` };
  }
  const photo = savePhoto(p.photo);
  if (s.selfie && !photo) return { error: "Take a selfie to punch in" };
  const site = loc && s.sites.length ? s.sites.map((x) => ({ x, d: metres(loc, x) })).sort((a, b) => a.d - b.d)[0] : null;
  const siteName = (site && site.d <= site.x.radius + 100 ? site.x.name : null) ?? (net ? `${net.name} Wi-Fi` : null);
  const ipKey = ip ? netKey(ip) ?? null : null;
  const cur = attendance.get(e.id, date), sh = shiftOf(e, s);
  if (!cur?.inAt) {
    const j = judgeDay(sh, istMinutes(t), null);
    if (cur) hrDb().prepare("UPDATE HrAttendance SET status='present', inAt=?, inLat=?, inLng=?, inPhoto=?, inIp=?, site=?, lateMins=?, source='punch', updatedAt=? WHERE id=?")
      .run(t, loc?.lat ?? null, loc?.lng ?? null, photo, ipKey, siteName, j.late, t, cur.id);
    else hrDb().prepare("INSERT INTO HrAttendance (id, employeeId, date, status, inAt, inLat, inLng, inPhoto, inIp, site, lateMins, source, updatedAt) VALUES (?,?,?,'present',?,?,?,?,?,?,?,'punch',?)")
      .run(createId(), e.id, date, t, loc?.lat ?? null, loc?.lng ?? null, photo, ipKey, siteName, j.late, t);
    return { att: attendance.get(e.id, date)!, did: "in" };
  }
  const j = judgeDay(sh, istMinutes(cur.inAt), istMinutes(t));
  hrDb().prepare("UPDATE HrAttendance SET outAt=?, outLat=?, outLng=?, outPhoto=?, outIp=?, workMins=?, otMins=?, status=?, updatedAt=? WHERE id=?")
    .run(t, loc?.lat ?? null, loc?.lng ?? null, photo, ipKey, j.work, e.otEligible ? j.ot : 0, j.half ? "half" : "present", t, cur.id);
  return { att: attendance.get(e.id, date)!, did: "out" };
}

// ── leave ────────────────────────────────────────────────────────────────────

export const leave = {
  list(opts: { employeeId?: string; status?: string } = {}): Leave[] {
    const w: string[] = [], a: unknown[] = [];
    if (opts.employeeId) { w.push("employeeId = ?"); a.push(opts.employeeId); }
    if (opts.status) { w.push("status = ?"); a.push(opts.status); }
    return (hrDb().prepare(`SELECT * FROM HrLeave ${w.length ? "WHERE " + w.join(" AND ") : ""} ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, fromDate DESC LIMIT 500`).all(...a) as Row[]).map(leaveRow);
  },
  get(id: string) { const r = hrDb().prepare("SELECT * FROM HrLeave WHERE id = ?").get(id) as Row | undefined; return r ? leaveRow(r) : null; },
  /** Approved leave covering a date */
  on(employeeId: string, date: string): Leave | null {
    const r = hrDb().prepare("SELECT * FROM HrLeave WHERE employeeId = ? AND status = 'approved' AND fromDate <= ? AND toDate >= ? LIMIT 1").get(employeeId, date, date) as Row | undefined;
    return r ? leaveRow(r) : null;
  },
  approvedIn(from: string, to: string): Leave[] {
    return (hrDb().prepare("SELECT * FROM HrLeave WHERE status = 'approved' AND fromDate <= ? AND toDate >= ?").all(to, from) as Row[]).map(leaveRow);
  },
  overlaps(employeeId: string, from: string, to: string, exceptId = ""): boolean {
    return !!hrDb().prepare("SELECT 1 FROM HrLeave WHERE employeeId = ? AND status IN ('pending','approved') AND fromDate <= ? AND toDate >= ? AND id <> ?").get(employeeId, to, from, exceptId);
  },
  create(v: { employeeId: string; typeId: string; fromDate: string; toDate: string; half: boolean; reason: string | null; createdBy: string | null; status?: Leave["status"]; decidedBy?: string | null }): Leave {
    const e = staff.get(v.employeeId)!, s = hrSettings();
    const days = leaveDays(v.fromDate, v.toDate, v.half, (d) => !!offKind(e, d, s));
    const id = createId(), t = now();
    hrDb().prepare("INSERT INTO HrLeave (id, employeeId, typeId, fromDate, toDate, half, days, reason, status, decidedBy, decidedAt, createdBy, createdAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, v.employeeId, v.typeId, v.fromDate, v.toDate, v.half ? 1 : 0, days, v.reason, v.status ?? "pending", v.decidedBy ?? null, v.status === "approved" ? t : null, v.createdBy, t);
    return leave.get(id)!;
  },
  decide(id: string, status: "approved" | "rejected" | "cancelled", by: string | null) {
    hrDb().prepare("UPDATE HrLeave SET status = ?, decidedBy = ?, decidedAt = ? WHERE id = ?").run(status, by, now(), id);
    return leave.get(id);
  },
  /** Days left of each leave type this calendar year */
  balances(employeeId: string, year = todayIst().slice(0, 4)) {
    const used = hrDb().prepare("SELECT typeId, SUM(days) AS d FROM HrLeave WHERE employeeId = ? AND status = 'approved' AND substr(fromDate,1,4) = ? GROUP BY typeId").all(employeeId, year) as { typeId: string; d: number }[];
    const pending = hrDb().prepare("SELECT typeId, SUM(days) AS d FROM HrLeave WHERE employeeId = ? AND status = 'pending' AND substr(fromDate,1,4) = ? GROUP BY typeId").all(employeeId, year) as { typeId: string; d: number }[];
    return hrSettings().leaveTypes.map((t) => {
      const u = used.find((x) => x.typeId === t.id)?.d ?? 0, p = pending.find((x) => x.typeId === t.id)?.d ?? 0;
      const left = t.perYear ? Math.max(0, t.perYear - u) : null;
      return { ...t, used: u, pending: p, left, available: left === null ? null : Math.max(0, left - p) };
    });
  },
  /** Working days a request would take for them (weekly offs and holidays left out) */
  daysFor(employeeId: string, from: string, to: string, half: boolean) {
    const e = staff.get(employeeId), s = hrSettings();
    return e ? leaveDays(from, to, half, (d) => !!offKind(e, d, s)) : 0;
  },
  /** Approved leave starting between two dates (for "coming up") */
  startingIn(from: string, to: string): Leave[] {
    return (hrDb().prepare("SELECT * FROM HrLeave WHERE status = 'approved' AND fromDate BETWEEN ? AND ? ORDER BY fromDate").all(from, to) as Row[]).map(leaveRow);
  },
};

// ── advances and loans ───────────────────────────────────────────────────────

export const advances = {
  list(employeeId?: string): Advance[] {
    return (employeeId ? hrDb().prepare("SELECT * FROM HrAdvance WHERE employeeId = ? ORDER BY givenOn DESC").all(employeeId) : hrDb().prepare("SELECT * FROM HrAdvance ORDER BY givenOn DESC").all()) as Advance[];
  },
  get(id: string) { return (hrDb().prepare("SELECT * FROM HrAdvance WHERE id = ?").get(id) as Advance | undefined) ?? null; },
  create(v: Pick<Advance, "employeeId" | "kind" | "amount" | "monthlyCut" | "givenOn" | "note">): Advance {
    const id = createId();
    hrDb().prepare("INSERT INTO HrAdvance (id, employeeId, kind, amount, monthlyCut, givenOn, note, createdAt) VALUES (?,?,?,?,?,?,?,?)").run(id, v.employeeId, v.kind, v.amount, v.monthlyCut, v.givenOn, v.note, now());
    return advances.get(id)!;
  },
  update(id: string, v: Partial<Pick<Advance, "monthlyCut" | "note" | "status">>) {
    const keys = (["monthlyCut", "note", "status"] as const).filter((k) => k in v);
    if (keys.length) hrDb().prepare(`UPDATE HrAdvance SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).run(...keys.map((k) => v[k] ?? null), id);
    return advances.get(id);
  },
  remove(id: string) { hrDb().prepare("DELETE FROM HrAdvance WHERE id = ? AND recovered = 0").run(id); },
  /** Payroll took (or gave back) some of it */
  adjust(id: string, delta: number) {
    hrDb().prepare("UPDATE HrAdvance SET recovered = MIN(amount, MAX(0, recovered + ?)), status = CASE WHEN recovered + ? >= amount THEN 'closed' ELSE 'open' END WHERE id = ?").run(delta, delta, id);
  },
};

// ── a month of someone's days ────────────────────────────────────────────────

/** How each day of a month counted for one person (for payroll and their calendar). Days still to come count as worked. */
export function monthKinds(e: Employee, month: string, s = hrSettings(), atts?: Attendance[], leaves?: Leave[]): DayKind[] {
  const n = monthDays(month), today = todayIst();
  const from = `${month}-01`, to = `${month}-${String(n).padStart(2, "0")}`;
  const a = atts ?? attendance.range(e.id, from, to);
  const ls = leaves ?? leave.list({ employeeId: e.id, status: "approved" }).filter((l) => l.fromDate <= to && l.toDate >= from);
  const types = new Map(s.leaveTypes.map((t) => [t.id, t]));
  const out: DayKind[] = [];
  for (let i = 1; i <= n; i++) {
    const d = `${month}-${String(i).padStart(2, "0")}`;
    if ((e.joinedOn && d < e.joinedOn) || (e.leftOn && d > e.leftOn)) { out.push("notjoined"); continue; }
    const rec = a.find((x) => x.date === d && x.employeeId === e.id);
    const l = ls.find((x) => x.employeeId === e.id && x.fromDate <= d && x.toDate >= d);
    if (rec) {
      if (rec.status === "leave") { out.push(l && types.get(l.typeId)?.paid === false ? "unpaid" : "leave"); continue; }
      // A paid half-day leave covers the half they didn't work
      if (l?.half && types.get(l.typeId)?.paid !== false && (rec.status === "half" || rec.status === "absent")) { out.push(rec.status === "half" ? "present" : "half"); continue; }
      out.push(rec.status === "absent" ? "absent" : rec.status); continue;
    }
    const off = offKind(e, d, s);
    if (l && !off) {
      const paid = types.get(l.typeId)?.paid !== false;
      out.push(l.half ? (paid ? "present" : "half") : paid ? "leave" : "unpaid"); continue;
    }
    if (off) { out.push(off); continue; }
    out.push(!e.track || d >= today ? "present" : "absent");
  }
  return out;
}

// ── payroll ──────────────────────────────────────────────────────────────────

export const payroll = {
  runs(): PayRun[] { return (hrDb().prepare("SELECT * FROM HrPayRun ORDER BY month DESC").all() as Row[]).map(runRow); },
  get(id: string): PayRun | null { const r = hrDb().prepare("SELECT * FROM HrPayRun WHERE id = ?").get(id) as Row | undefined; return r ? runRow(r) : null; },
  byMonth(month: string): PayRun | null { const r = hrDb().prepare("SELECT * FROM HrPayRun WHERE month = ?").get(month) as Row | undefined; return r ? runRow(r) : null; },
  slips(runId: string): Payslip[] {
    return (hrDb().prepare("SELECT s.*, r.month FROM HrPayslip s JOIN HrPayRun r ON r.id = s.runId WHERE runId = ?").all(runId) as Row[])
      .map((r) => ({ ...(r as unknown as Payslip), data: json<SlipData>(r.data as string, {} as SlipData) })).sort((a, b) => a.data.name.localeCompare(b.data.name));
  },
  slip(id: string): Payslip | null {
    const r = hrDb().prepare("SELECT s.*, r.month FROM HrPayslip s JOIN HrPayRun r ON r.id = s.runId WHERE s.id = ?").get(id) as Row | undefined;
    return r ? { ...(r as unknown as Payslip), data: json<SlipData>(r.data as string, {} as SlipData) } : null;
  },
  slipsFor(employeeId: string): (Payslip & { status: PayRun["status"] })[] {
    return (hrDb().prepare("SELECT s.*, r.month, r.status FROM HrPayslip s JOIN HrPayRun r ON r.id = s.runId WHERE s.employeeId = ? AND r.status <> 'draft' ORDER BY r.month DESC").all(employeeId) as Row[])
      .map((r) => ({ ...(r as unknown as Payslip & { status: PayRun["status"] }), data: json<SlipData>(r.data as string, {} as SlipData) }));
  },

  /** Work out one person's slip for a month, keeping any extras typed in before. */
  computeSlip(e: Employee, month: string, prev?: SlipData | null, cache?: { atts: Attendance[]; leaves: Leave[] }): SlipData {
    const s = hrSettings(), sh = shiftOf(e, s);
    const from = `${month}-01`, to = `${month}-${String(monthDays(month)).padStart(2, "0")}`;
    const atts = cache ? cache.atts.filter((a) => a.employeeId === e.id) : attendance.range(e.id, from, to);
    const kinds = monthKinds(e, month, s, atts, cache ? cache.leaves.filter((l) => l.employeeId === e.id) : undefined);
    const extras = prev?.extras ?? [], otherDeductions = prev?.otherDeductions ?? [];
    const recoveries = advances.list(e.id).filter((a) => a.status === "open" && a.givenOn <= to)
      .map((a) => ({ id: a.id, label: a.kind === "loan" ? "Loan instalment" : "Advance recovery", amount: Math.min(a.monthlyCut, a.amount - a.recovered) }));
    const pay = computePay({
      salary: e.salary, gender: e.gender, month: Number(month.slice(5)), days: kinds,
      otMinutes: atts.reduce((t, a) => t + (a.otMins || 0), 0), otEligible: e.otEligible, otRate: e.otRate, otMultiplier: s.otMultiplier,
      shiftHours: shiftMinutes(sh.start, sh.end) / 60, pfOn: e.pfOn, esiOn: e.esiOn, ptOn: e.ptOn, tds: e.tdsMonthly,
      recoveries, extras, otherDeductions, rules: s.statutory,
    });
    return { ...pay, name: e.name, code: e.code, designation: e.designation, department: e.department, uan: e.uan, esicNo: e.esicNo, pan: e.pan,
      bankName: e.bankName, bankAccount: e.bankAccount, ifsc: e.ifsc, payMode: e.payMode, joinedOn: e.joinedOn, extras, otherDeductions };
  },

  /** Start (or redo) a month's payroll: one slip for everyone who worked any part of it. */
  build(month: string, by: string | null): PayRun {
    const g = hrDb(), t = now();
    let run = payroll.byMonth(month);
    if (run && run.status !== "draft") return run;
    const from = `${month}-01`, to = `${month}-${String(monthDays(month)).padStart(2, "0")}`;
    const people = staff.list(true).filter((e) => (!e.joinedOn || e.joinedOn <= to) && (!e.leftOn || e.leftOn >= from) && (e.status === "active" || (e.leftOn && e.leftOn >= from)));
    const cache = { atts: attendance.rangeAll(from, to), leaves: leave.approvedIn(from, to) };
    g.transaction(() => {
      if (!run) { const id = createId(); g.prepare("INSERT INTO HrPayRun (id, month, status, createdBy, createdAt) VALUES (?,?,'draft',?,?)").run(id, month, by, t); run = payroll.get(id)!; }
      // Keep each person's slip id, so links to a payslip keep working after it's worked out again
      const old = new Map(payroll.slips(run.id).map((p) => [p.employeeId, p]));
      g.prepare("DELETE FROM HrPayslip WHERE runId = ?").run(run.id);
      const ins = g.prepare("INSERT INTO HrPayslip (id, runId, employeeId, data, net) VALUES (?,?,?,?,?)");
      for (const e of people) {
        const prev = old.get(e.id);
        const d = payroll.computeSlip(e, month, prev?.data, cache);
        if (!d.gross && !monthlyGrossOf(e)) continue; // no salary set yet
        ins.run(prev?.id ?? createId(), run.id, e.id, JSON.stringify(d), d.net);
      }
      payroll.retotal(run.id);
    })();
    return payroll.get(run!.id)!;
  },
  /** Change one slip's extras / deductions and work it out again */
  setExtras(slipId: string, extras: Component[], otherDeductions: Component[]) {
    const p = payroll.slip(slipId); if (!p) return null;
    const e = staff.get(p.employeeId); if (!e) return null;
    const d = payroll.computeSlip(e, p.month, { ...p.data, extras, otherDeductions });
    hrDb().prepare("UPDATE HrPayslip SET data = ?, net = ? WHERE id = ?").run(JSON.stringify(d), d.net, slipId);
    payroll.retotal(p.runId);
    return payroll.slip(slipId);
  },
  retotal(runId: string) {
    const slips = payroll.slips(runId);
    const sum = (f: (d: SlipData) => number) => slips.reduce((t, p) => t + f(p.data), 0);
    const line = (d: SlipData, n: string) => d.deductions.filter((x) => x.name === n).reduce((t, x) => t + x.amount, 0) + d.employer.filter((x) => x.name === `Employer ${n}`).reduce((t, x) => t + x.amount, 0);
    const totals: PayRun["totals"] = {
      staff: slips.length, gross: sum((d) => d.gross), deductions: sum((d) => d.totalDeductions), net: sum((d) => d.net), employerCost: sum((d) => d.employerCost),
      pf: sum((d) => line(d, "PF")), esi: sum((d) => line(d, "ESI")), pt: sum((d) => line(d, "Professional tax")), tds: sum((d) => line(d, "TDS")),
    };
    hrDb().prepare("UPDATE HrPayRun SET totals = ? WHERE id = ?").run(JSON.stringify(totals), runId);
  },
  /** Lock the month: advances are taken back and the salary goes into Accounts. */
  finalise(runId: string) {
    const run = payroll.get(runId); if (!run || run.status !== "draft") return run;
    hrDb().transaction(() => {
      for (const p of payroll.slips(runId)) for (const d of p.data.deductions) if (d.ref) advances.adjust(d.ref, d.amount);
      hrDb().prepare("UPDATE HrPayRun SET status = 'final', finalisedAt = ? WHERE id = ?").run(now(), runId);
    })();
    return payroll.get(runId);
  },
  /** Back to draft (before paying): recoveries are given back. */
  reopen(runId: string) {
    const run = payroll.get(runId); if (!run || run.status !== "final") return run;
    hrDb().transaction(() => {
      for (const p of payroll.slips(runId)) for (const d of p.data.deductions) if (d.ref) advances.adjust(d.ref, -d.amount);
      hrDb().prepare("UPDATE HrPayRun SET status = 'draft', finalisedAt = NULL WHERE id = ?").run(runId);
    })();
    return payroll.get(runId);
  },
  markPaid(runId: string) { hrDb().prepare("UPDATE HrPayRun SET status = 'paid', paidAt = ? WHERE id = ? AND status = 'final'").run(now(), runId); return payroll.get(runId); },
  remove(runId: string) { hrDb().prepare("DELETE FROM HrPayRun WHERE id = ? AND status = 'draft'").run(runId); },
};
const monthlyGrossOf = (e: Employee) => e.salary.basic + e.salary.hra + e.salary.allowances.reduce((t, a) => t + a.amount, 0);
