"use client";

import { X } from "lucide-react";

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** ISO string (or legacy "YYYY-MM-DD") → local date + time parts. */
export function splitLocal(value: string | null | undefined): { date: string; time: string } {
  if (!value) return { date: "", time: "" };
  if (value.length === 10) return { date: value, time: "09:00" };
  const d = new Date(value);
  return isNaN(d.getTime()) ? { date: "", time: "" } : { date: ymd(d), time: hm(d) };
}

/** True when the stored value carries a time of day (legacy values are date-only). */
export const hasTime = (value: string | null | undefined) => !!value && value.length > 10;

export function formatDue(value: string, opts: { withDate?: boolean } = {}) {
  const d = new Date(hasTime(value) ? value : `${value}T00:00:00`);
  const date = d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  const time = hasTime(value) ? d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s?([ap])m/i, (_, x) => ` ${x.toUpperCase()}M`) : "";
  return opts.withDate === false ? time : time ? `${date}, ${time}` : date;
}

function at(offsetDays: number, hour: number, minute = 0) {
  const d = new Date(); d.setDate(d.getDate() + offsetDays); d.setHours(hour, minute, 0, 0); return d;
}

const PRESETS: { label: string; make: () => Date }[] = [
  { label: "In 1 hour", make: () => new Date(Date.now() + 3600e3 - ((Date.now() + 3600e3) % 300000)) },
  { label: "Today 6 PM", make: () => at(0, 18) },
  { label: "Tomorrow 10 AM", make: () => at(1, 10) },
  { label: "In 3 days", make: () => at(3, 10) },
  { label: "Next Monday", make: () => { const d = at(0, 10); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); return d; } },
];

/**
 * Date + time picker. `value` and `onChange` use ISO strings (or "" for none).
 * Picking a date alone defaults the time to 9:00 AM; quick buttons fill both.
 */
export function DateTimeField({ value, onChange, label = "Date and time", presets = true, className = "" }: {
  value: string; onChange: (iso: string) => void; label?: string; presets?: boolean; className?: string;
}) {
  const { date, time } = splitLocal(value);
  const emit = (d: string, t: string) => { if (!d) return onChange(""); const x = new Date(`${d}T${t || "09:00"}:00`); onChange(isNaN(x.getTime()) ? "" : x.toISOString()); };
  const input = "rounded-md border bg-background px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 [color-scheme:light] dark:[color-scheme:dark]";
  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <input type="date" aria-label={`${label}: date`} value={date} onChange={(e) => emit(e.target.value, time)} className={`${input} flex-1 min-w-[9.5rem]`} />
        <input type="time" aria-label={`${label}: time`} value={date ? time : ""} disabled={!date} onChange={(e) => emit(date, e.target.value)} className={`${input} w-[7.5rem] disabled:opacity-50`} />
        {value && <button type="button" onClick={() => onChange("")} aria-label={`Clear ${label.toLowerCase()}`} className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted"><X className="w-4 h-4" /></button>}
      </div>
      {presets && (
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((p) => (
            <button key={p.label} type="button" onClick={() => onChange(p.make().toISOString())}
              className="px-2 py-0.5 rounded-full border text-xs text-muted-foreground hover:text-foreground hover:bg-muted">{p.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}
