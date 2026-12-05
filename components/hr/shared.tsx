"use client";

/** DBS Easy HR: shared types, data hooks and the small pieces every HR screen uses. */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { formatINR } from "@/lib/gst";
export { api, Shell } from "@/components/invoices/shared";
import { api } from "@/components/invoices/shared";

export type Shift = { id: string; name: string; start: string; end: string; grace: number; halfDayHours: number };
export type LeaveType = { id: string; name: string; perYear: number; paid: boolean };
export type Site = { id: string; name: string; lat: number; lng: number; radius: number };
export type Settings = {
  shifts: Shift[]; weeklyOff: number[]; leaveTypes: LeaveType[]; holidays: { date: string; name: string }[]; sites: Site[];
  selfie: boolean; onSite: boolean; wifiOnly: boolean; networks: { id: string; name: string; ip: string }[]; otMultiplier: number;
  statutory: { pf: { on: boolean; rate: number; employerRate: number; capped: boolean; capWage: number }; esi: { on: boolean; rate: number; employerRate: number; limit: number }; ptState: string };
};
export type Meta = {
  role: "manager" | "member"; me: { id: string; name: string } | null; settings: Settings; ptStates: { id: string; name: string }[];
  staff: { id: string; name: string; code: string | null; designation: string | null; status: string; userId: string | null }[];
  users: { id: string; name: string }[]; here: { ip: string | null; office: string | null } | null; accounts: boolean; payFrom: { id: string; name: string }[];
};
export type TodayState = "in" | "out" | "late" | "leave" | "off" | "absent" | "notyet" | "half";
export type TodayRow = {
  id: string; name: string; designation: string | null; phone: string | null; state: TodayState; inAt: string | null; outAt: string | null;
  lateMins: number; workMins: number; photo: string | null; site: string | null; shift: string; offName: string | null; leaveName: string | null;
};
export type Board = { date: string; rows: TodayRow[]; counts: { total: number; in: number; late: number; leave: number; absent: number; notyet: number; off: number } };
export type LeaveRow = {
  id: string; employeeId: string; typeId: string; fromDate: string; toDate: string; half: boolean; days: number; reason: string | null;
  status: "pending" | "approved" | "rejected" | "cancelled"; createdAt: string; name: string; typeName: string;
};
export type Component = { name: string; amount: number };
export type Salary = { basic: number; hra: number; allowances: Component[] };
export type Employee = {
  id: string; code: string | null; name: string; phone: string | null; email: string | null; userId: string | null;
  designation: string | null; department: string | null; gender: "male" | "female" | "other" | null; dob: string | null; joinedOn: string | null; leftOn: string | null;
  status: "active" | "left"; shiftId: string | null; weeklyOff: number[] | null; track: boolean; punchToken: string;
  pan: string | null; aadhaarLast4: string | null; uan: string | null; esicNo: string | null; bankName: string | null; bankAccount: string | null; ifsc: string | null;
  payMode: "bank" | "cash" | "upi"; salary: Salary; pfOn: boolean; esiOn: boolean; ptOn: boolean; tdsMonthly: number; otEligible: boolean; otRate: number; notes: string | null;
};
export type PayLine = { name: string; amount: number; ref?: string };
export type SlipData = {
  daysInMonth: number; paidDays: number; lopDays: number; presentDays: number; leaveDays: number; offDays: number;
  earnings: PayLine[]; deductions: PayLine[]; employer: PayLine[]; gross: number; totalDeductions: number; net: number; employerCost: number;
  name: string; code: string | null; designation: string | null; department: string | null; uan: string | null; esicNo: string | null; pan: string | null;
  bankName: string | null; bankAccount: string | null; ifsc: string | null; payMode: string; joinedOn: string | null; extras: Component[]; otherDeductions: Component[];
};
export type Slip = { id: string; runId: string; employeeId: string; month: string; data: SlipData; net: number };
export type Run = {
  id: string; month: string; status: "draft" | "final" | "paid"; createdAt: string; finalisedAt: string | null; paidAt: string | null;
  totals: { staff: number; gross: number; deductions: number; net: number; employerCost: number; pf: number; esi: number; pt: number; tds: number };
};

export function useHrMeta() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const load = useCallback(() => { void api<Meta>("/api/hr/meta").then((r) => r.ok && setMeta(r.data)); }, []);
  useEffect(load, [load]);
  return { meta, reload: load };
}

export const inr = (p: number) => formatINR(p, { decimals: false });
export const rupees = (p: number) => (p ? String(p / 100) : "");
const IST = { timeZone: "Asia/Kolkata" } as const;
export const fmtTime = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-IN", { ...IST, hour: "numeric", minute: "2-digit" }).toLowerCase() : "–");
export const fmtDay = (d: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { ...opts, timeZone: "UTC" });
export const monthLabel = (m: string) => new Date(m + "-01T00:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
export const hours = (mins: number) => (mins ? `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, "0")}m` : "–");
export const todayIst = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const dateRange = (a: string, b: string, half?: boolean) => (half ? `${fmtDay(a)} · half day` : a === b ? fmtDay(a) : `${fmtDay(a, { day: "numeric", month: "short" })} – ${fmtDay(b, { day: "numeric", month: "short" })}`);
export const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const STATE: Record<TodayState, { label: string; dot: string; pill: string }> = {
  in: { label: "In", dot: "bg-emerald-500", pill: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" },
  late: { label: "Late", dot: "bg-amber-500", pill: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" },
  out: { label: "Done", dot: "bg-slate-400", pill: "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200" },
  half: { label: "Half day", dot: "bg-orange-500", pill: "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300" },
  leave: { label: "On leave", dot: "bg-sky-500", pill: "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300" },
  off: { label: "Off", dot: "bg-slate-300", pill: "bg-muted text-muted-foreground" },
  absent: { label: "Absent", dot: "bg-red-500", pill: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300" },
  notyet: { label: "Not in yet", dot: "bg-slate-300", pill: "bg-muted text-muted-foreground" },
};
export function StatePill({ s }: { s: TodayState }) {
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATE[s].pill}`}><span className={`size-1.5 rounded-full ${STATE[s].dot}`} />{STATE[s].label}</span>;
}
/** How each day of a month counted, for calendars */
export const DAY: Record<string, { label: string; cls: string }> = {
  present: { label: "Present", cls: "bg-emerald-500 text-white" }, half: { label: "Half day", cls: "bg-orange-400 text-white" },
  absent: { label: "Absent", cls: "bg-red-500 text-white" }, leave: { label: "Paid leave", cls: "bg-sky-500 text-white" },
  unpaid: { label: "Unpaid leave", cls: "bg-rose-300 text-rose-950" }, holiday: { label: "Holiday", cls: "bg-violet-200 text-violet-900 dark:bg-violet-500/30 dark:text-violet-100" },
  weekoff: { label: "Off", cls: "bg-muted text-muted-foreground" }, notjoined: { label: "–", cls: "bg-transparent text-muted-foreground/40" },
};

const TONES = ["bg-indigo-100 text-indigo-700", "bg-pink-100 text-pink-700", "bg-teal-100 text-teal-700", "bg-amber-100 text-amber-700", "bg-violet-100 text-violet-700", "bg-sky-100 text-sky-700"];
export function Initials({ name, size = 40, photo }: { name: string; size?: number; photo?: string | null }) {
  const [broken, setBroken] = useState(false);
  const t = TONES[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % TONES.length];
  const ini = name.trim().split(/\s+/).slice(0, 2).map((x) => x[0]?.toUpperCase()).join("");
  if (photo && !broken) return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/api/hr/photo/${photo}`} alt="" width={size} height={size} onError={() => setBroken(true)} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  );
  return <span className={`grid shrink-0 place-items-center rounded-full font-bold dark:bg-white/10 dark:text-white ${t}`} style={{ width: size, height: size, fontSize: size * 0.36 }}>{ini}</span>;
}

/** Page frame: one centred column that reads well on a phone and on a computer */
export function Page({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return <div className="page flex-1 overflow-y-auto"><div className={`mx-auto w-full ${wide ? "max-w-5xl" : "max-w-3xl"} space-y-5 px-4 pb-28 pt-4 md:px-8 md:pb-10 md:pt-8`}>{children}</div></div>;
}
export function Title({ title, eyebrow, back, actions }: { title: ReactNode; eyebrow?: ReactNode; back?: { href: string; label: string }; actions?: ReactNode }) {
  return (
    <header data-standalone className="space-y-1">
      {back && <Link href={back.href} className="-ml-1.5 inline-flex h-9 items-center gap-0.5 text-[15px] font-medium text-indigo-600 dark:text-indigo-400"><ChevronLeft className="w-5 h-5" />{back.label}</Link>}
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          {eyebrow && <p className="text-[13px] text-muted-foreground">{eyebrow}</p>}
          <h1 className="font-heading text-[28px] font-extrabold leading-tight tracking-tight md:text-3xl">{title}</h1>
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
export const label = "m-group-label";
export const input = "h-12 w-full rounded-2xl border border-border/70 bg-card px-4 text-[16px] outline-none focus:ring-2 focus:ring-indigo-500 md:text-[15px]";
export const primary = "m-press inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 text-[15px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50";
export const ghost = "m-press inline-flex h-12 items-center justify-center gap-2 rounded-2xl border border-border/70 bg-card px-5 text-[15px] font-semibold hover:bg-muted disabled:opacity-50";

export function Field({ label: l, hint, children, className = "" }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-[13px] font-semibold text-muted-foreground">{l}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}
export function Toggle({ on, onChange, label: l, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="m-row w-full text-left">
      <span className="flex-1"><span className="block font-medium">{l}</span>{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? "bg-indigo-600" : "bg-muted-foreground/30"}`}><span className={`absolute top-0.5 size-6 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} /></span>
    </button>
  );
}
/** Segmented control */
export function Seg<T extends string>({ value, onChange, items, label: l }: { value: T; onChange: (v: T) => void; items: { id: T; label: ReactNode }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={l} className="grid gap-1 rounded-2xl bg-muted p-1 text-[13px] font-semibold" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((it) => (
        <button key={it.id} type="button" role="radio" aria-checked={value === it.id} onClick={() => onChange(it.id)}
          className={`m-press h-9 truncate rounded-xl px-2 transition-colors ${value === it.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}>{it.label}</button>
      ))}
    </div>
  );
}
export function Empty({ icon: Icon, title, text, children }: { icon: React.ComponentType<{ className?: string }>; title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="phone-card px-6 py-10 text-center">
      <Icon className="mx-auto w-9 h-9 text-muted-foreground/70" />
      <p className="mt-3 font-semibold">{title}</p>
      {text && <p className="mx-auto mt-1 max-w-xs text-sm text-muted-foreground">{text}</p>}
      {children && <div className="mt-4 flex justify-center gap-2">{children}</div>}
    </div>
  );
}
export function Notice({ msg, onClose }: { msg: { ok: boolean; text: string } | null; onClose: () => void }) {
  useEffect(() => { if (!msg) return; const t = setTimeout(onClose, 3500); return () => clearTimeout(t); }, [msg, onClose]);
  if (!msg) return null;
  return (
    <div role="status" className={`fixed inset-x-4 z-[70] mx-auto max-w-sm rounded-2xl px-4 py-3 text-sm font-semibold text-white shadow-xl md:bottom-6 ${msg.ok ? "bg-[#0b1b3a]" : "bg-red-600"}`}
      style={{ bottom: "calc(var(--mobile-nav-h, 0px) + 16px)" }}>{msg.text}</div>
  );
}

/** Someone's private punch-in link, and a WhatsApp message that sends it */
export const punchLink = (token: string) => (typeof window === "undefined" ? `/s/${token}` : `${window.location.origin}/s/${token}`);
export const waLink = (phone: string | null, text: string) => {
  const d = (phone ?? "").replace(/\D/g, "");
  const to = d.length === 10 ? `91${d}` : d;
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
};
