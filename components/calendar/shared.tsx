"use client";

/** DBS Easy Calendar: shared types, data hooks, date words and the small pieces every Calendar screen uses. */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
export { api, Shell } from "@/components/invoices/shared";
import { api } from "@/components/invoices/shared";
import { addDays, istDate, todayIst, weekday, type Hours, type Repeat } from "@/lib/calendar-time";
export { addDays, todayIst, weekday };

export type Person = { id: string; name: string };
export type Layer = { id: string; label: string };
export type Meta = { role: "manager" | "member"; me: Person; people: Person[]; hours: Hours; mail: boolean; layers: Layer[] };
export type Kind = "event" | "busy" | "task" | "followup" | "ptask" | "project" | "leave" | "holiday" | "invoice";
export type Item = {
  id: string; eventId: string | null; occ: string | null; kind: Kind; title: string; start: string; end: string; allDay: boolean;
  color: string | null; people: string[]; href: string | null; repeat?: Repeat; editable?: boolean; response?: "pending" | "yes" | "no" | "maybe" | null;
  location?: string | null; link?: string | null; guest?: string | null; booking?: boolean; sub?: string | null;
};
export type Attendee = { userId: string; name: string; response: "pending" | "yes" | "no" | "maybe" };
export type { Question } from "@/lib/calendar-db";
import type { Outcome, Question } from "@/lib/calendar-db";
export type EventFull = {
  id: string; title: string; description: string | null; location: string | null; link: string | null; startAt: string; endAt: string; allDay: boolean;
  busy: boolean; color: string | null; private: boolean; repeat: Repeat; repeatUntil: string | null; remindMins: number | null; ownerId: string; ownerName: string | null;
  contactId: string | null; contactName: string | null; leadId: string | null; bookingTypeId: string | null; guestName: string | null; guestEmail: string | null;
  guestPhone: string | null; guestNotes: string | null; status: "confirmed" | "cancelled"; outcome: Outcome | null; guestAnswers: { q: string; a: string }[]; attendees: Attendee[]; editable: boolean; mine: boolean;
};
export type BookingType = {
  id: string; slug: string; name: string; description: string | null; duration: number; step: number; buffer: number; minNoticeMins: number; maxDays: number;
  hosts: string[]; location: string | null; link: string | null; color: string; askPhone: boolean; makeLead: boolean; guestRemindMins: number | null; questions: Question[]; active: boolean; canEdit: boolean;
};

export function useCalMeta() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const load = useCallback(() => { void api<Meta>("/api/cal/meta").then((r) => r.ok && setMeta(r.data)); }, []);
  useEffect(load, [load]);
  return { meta, reload: load };
}

// ── dates and words (India time) ─────────────────────────────────────────────

const IST = { timeZone: "Asia/Kolkata" } as const;
export const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const dayOf = (iso: string) => (iso.length > 10 ? istDate(iso) : iso);
export const fmtDay = (d: string, o: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { ...o, timeZone: "UTC" });
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { ...IST, hour: "numeric", minute: "2-digit" }).toLowerCase().replace(":00", "");
export const monthLabel = (d: string) => fmtDay(d, { month: "long", year: "numeric" });
export const startOfWeek = (d: string) => addDays(d, -((weekday(d) + 6) % 7)); // weeks start on Monday
export const startOfMonth = (d: string) => d.slice(0, 8) + "01";
export const addMonths = (d: string, n: number) => { const [y, m] = d.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); return t.toISOString().slice(0, 10); };
/** "Wed 12 Dec, 3 – 4 pm" */
export function whenLabel(i: { start: string; end: string; allDay: boolean }) {
  const s = dayOf(i.start), e = dayOf(i.end);
  if (i.allDay) return s === e ? `${fmtDay(s)} · all day` : `${fmtDay(s)} – ${fmtDay(e)}`;
  const same = istDate(i.start) === istDate(new Date(Date.parse(i.end) - 1).toISOString());
  return same ? `${fmtDay(s)}, ${fmtTime(i.start)} – ${fmtTime(i.end)}` : `${fmtDay(s)} ${fmtTime(i.start)} – ${fmtDay(istDate(i.end))} ${fmtTime(i.end)}`;
}
/** A WhatsApp chat with a customer (10 digits = an Indian number) */
export const waLink = (phone: string, text?: string) => { const d = phone.replace(/\D/g, ""); return `https://wa.me/${d.length === 10 ? `91${d}` : d}${text ? `?text=${encodeURIComponent(text)}` : ""}`; };
export const REPEAT_LABEL: Record<Repeat, string> = { none: "Doesn't repeat", daily: "Every day", weekdays: "Every weekday (Mon–Fri)", weekly: "Every week", monthly: "Every month", yearly: "Every year" };
export const REMIND_LABEL: [number | null, string][] = [[null, "No reminder"], [0, "When it starts"], [5, "5 minutes before"], [10, "10 minutes before"], [15, "15 minutes before"], [30, "30 minutes before"], [60, "1 hour before"], [120, "2 hours before"], [1440, "1 day before"]];

// ── colours ──────────────────────────────────────────────────────────────────

export const BRAND = "#2563eb";
export const SWATCHES = ["#2563eb", "#0891b2", "#059669", "#d97706", "#dc2626", "#db2777", "#7c3aed", "#475569"];
/** A colour per teammate in the team view (stable by their place in the list) */
export const PERSON_COLORS = ["#2563eb", "#db2777", "#059669", "#d97706", "#7c3aed", "#0891b2", "#dc2626", "#65a30d", "#c026d3", "#475569"];
export const KIND: Record<Exclude<Kind, "event">, { label: string; color: string }> = {
  busy: { label: "Busy", color: "#94a3b8" }, task: { label: "CRM task", color: "#d97706" }, followup: { label: "Follow-up", color: "#4f46e5" },
  ptask: { label: "Project task", color: "#ca8a04" }, project: { label: "Project due", color: "#ca8a04" }, leave: { label: "Leave", color: "#0284c7" },
  holiday: { label: "Holiday", color: "#7c3aed" }, invoice: { label: "Invoice due", color: "#0d9488" },
};

// ── page frame and form pieces (same look as the other apps) ─────────────────

export function Page({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return <div className="page flex-1 overflow-y-auto"><div className={`mx-auto w-full ${wide ? "max-w-6xl" : "max-w-3xl"} space-y-5 px-4 pb-28 pt-4 md:px-8 md:pb-10 md:pt-8`}>{children}</div></div>;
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
export const input = "h-12 w-full rounded-2xl border border-border/70 bg-card px-4 text-[16px] outline-none focus:ring-2 focus:ring-indigo-500 md:text-[15px]";
export const primary = "m-press inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 text-[15px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50";
export const ghost = "m-press inline-flex h-12 items-center justify-center gap-2 rounded-2xl border border-border/70 bg-card px-5 text-[15px] font-semibold hover:bg-muted disabled:opacity-50";
export const small = "m-press inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-3.5 text-sm font-semibold";

export function Field({ label, hint, children, className = "" }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-[13px] font-semibold text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}
export function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="m-row w-full text-left">
      <span className="flex-1 py-2"><span className="block font-medium">{label}</span>{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? "bg-indigo-600" : "bg-muted-foreground/30"}`}><span className={`absolute top-0.5 size-6 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} /></span>
    </button>
  );
}
/** Segmented control: white pill on a soft track */
export function Seg<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { id: T; label: ReactNode }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-1 rounded-2xl bg-muted p-1 text-[13px] font-semibold" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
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
      <span className="empty-icon"><Icon className="w-6 h-6" /></span>
      <p className="font-semibold">{title}</p>
      {text && <p className="mx-auto mt-1 max-w-xs text-sm text-muted-foreground">{text}</p>}
      {children && <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}
export function Notice({ msg, onClose }: { msg: { ok: boolean; text: string } | null; onClose: () => void }) {
  useEffect(() => { if (!msg) return; const t = setTimeout(onClose, 3500); return () => clearTimeout(t); }, [msg, onClose]);
  if (!msg) return null;
  return (
    <div role="status" className={`pop-in fixed inset-x-4 z-[70] mx-auto max-w-sm rounded-2xl px-4 py-3 text-sm font-semibold text-white shadow-xl md:bottom-6 ${msg.ok ? "bg-[#0b1b3a]" : "bg-red-600"}`}
      style={{ bottom: "calc(var(--mobile-nav-h, 0px) + 16px)" }}>{msg.text}</div>
  );
}
const TONES = ["bg-indigo-100 text-indigo-700", "bg-pink-100 text-pink-700", "bg-teal-100 text-teal-700", "bg-amber-100 text-amber-700", "bg-violet-100 text-violet-700", "bg-sky-100 text-sky-700"];
export function Initials({ name, size = 32 }: { name: string; size?: number }) {
  const t = TONES[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % TONES.length];
  const ini = name.trim().split(/\s+/).slice(0, 2).map((x) => x[0]?.toUpperCase()).join("");
  return <span className={`grid shrink-0 place-items-center rounded-full font-bold dark:bg-white/10 dark:text-white ${t}`} style={{ width: size, height: size, fontSize: size * 0.36 }}>{ini}</span>;
}
export { useConfirm } from "@/components/invoices/shared";
