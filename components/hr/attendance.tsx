"use client";

/**
 * Attendance for any day: everyone's punches, and a sheet to fix a day by hand (missed punch, half day, leave).
 * The month view is the register (muster roll): everyone × every day with totals, and a spreadsheet to download.
 */
import { useCallback, useEffect, useState } from "react";
import { CalendarCheck, ChevronLeft, ChevronRight, Download, MapPin } from "lucide-react";
import { ChipRow, PhoneSheet } from "@/components/mobile/ui";
import { api, addDays, DAY, DOW, Empty, Field, fmtDay, fmtTime, hours, Initials, input, monthLabel, Notice, Page, primary, ghost, Seg, StatePill, Title, todayIst, type Board, type TodayRow, type TodayState } from "./shared";

const IST_HM = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }) : "");
type Filter = "all" | "in" | "late" | "missing" | "away";
type Status = "present" | "half" | "absent" | "leave";

export function HrAttendance() {
  const [view, setView] = useState<"day" | "month">("day");
  const [date, setDate] = useState(todayIst());
  const [focus, setFocus] = useState<string | null>(null);
  return (
    <Page wide={view === "month"}>
      <Title title="Attendance" />
      <Seg label="View" value={view} onChange={setView} items={[{ id: "day", label: "Day" }, { id: "month", label: "Month register" }]} />
      {view === "day" ? <DayView date={date} setDate={setDate} focus={focus} clearFocus={() => setFocus(null)} />
        : <MonthRegister month={date.slice(0, 7)} setMonth={(m) => setDate(m === todayIst().slice(0, 7) ? todayIst() : `${m}-01`)} onPick={(d, id) => { setDate(d); setFocus(id); setView("day"); }} />}
    </Page>
  );
}

function DayView({ date, setDate, focus, clearFocus }: { date: string; setDate: (d: string) => void; focus: string | null; clearFocus: () => void }) {
  const [d, setD] = useState<Board | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [edit, setEdit] = useState<TodayRow | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [bulk, setBulk] = useState(false);
  const load = useCallback(() => { void api<Board>(`/api/hr/attendance?date=${date}`).then((r) => r.ok && setD(r.data)); }, [date]);
  useEffect(() => { setD(null); load(); }, [load]);
  // Opened from a day in the month register: go straight to that person
  useEffect(() => { if (!focus || !d) return; const r = d.rows.find((x) => x.id === focus); if (r) setEdit(r); clearFocus(); }, [focus, d, clearFocus]);

  const rows = (d?.rows ?? []).filter((r) => filter === "all" ? true : filter === "in" ? ["in", "out", "half"].includes(r.state) : filter === "late" ? r.lateMins > 0 : filter === "missing" ? r.state === "absent" || r.state === "notyet" : r.state === "leave" || r.state === "off");
  const c = d?.counts;
  const missing = (d?.rows ?? []).filter((r) => r.state === "absent" || r.state === "notyet");
  const isFuture = date > todayIst();

  async function markAllPresent() {
    setBulk(true);
    const r = await api<{ marked: number }>("/api/hr/attendance", { method: "POST", body: JSON.stringify({ employeeIds: missing.map((x) => x.id), date, status: "present" }) });
    setBulk(false);
    setMsg(r.ok ? { ok: true, text: `${r.data.marked} marked present` } : { ok: false, text: r.data.error ?? "Couldn't save" });
    load();
  }

  return (
    <>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setDate(addDays(date, -1))} aria-label="Day before" className="m-press grid size-11 shrink-0 place-items-center rounded-2xl border border-border/70 bg-card"><ChevronLeft className="w-5 h-5" /></button>
        <label className="relative flex h-11 flex-1 items-center justify-center rounded-2xl border border-border/70 bg-card text-[15px] font-semibold">
          {date === todayIst() ? `Today · ${fmtDay(date, { day: "numeric", month: "short" })}` : fmtDay(date, { weekday: "long", day: "numeric", month: "short" })}
          <input type="date" aria-label="Pick a day" value={date} max={todayIst()} onChange={(e) => e.target.value && setDate(e.target.value)} className="absolute inset-0 opacity-0" />
        </label>
        <button type="button" onClick={() => setDate(addDays(date, 1))} disabled={date >= todayIst()} aria-label="Next day" className="m-press grid size-11 shrink-0 place-items-center rounded-2xl border border-border/70 bg-card disabled:opacity-40"><ChevronRight className="w-5 h-5" /></button>
      </div>
      <ChipRow label="Show" value={filter} onChange={setFilter} items={[
        { id: "all", label: "Everyone", count: c?.total }, { id: "in", label: "Present", count: c ? c.in : undefined },
        { id: "late", label: "Late", count: c?.late }, { id: "missing", label: "Absent", count: c ? c.absent + c.notyet : undefined }, { id: "away", label: "Leave & off", count: c ? c.leave + c.off : undefined },
      ]} />

      {!d ? <div className="phone-card h-64 animate-pulse" /> : !d.rows.length ? <Empty icon={CalendarCheck} title="No staff yet" text="Add staff in the Staff tab." /> : rows.length === 0 ? <Empty icon={CalendarCheck} title="Nobody here" /> : (
        <ul className="phone-card divide-y divide-border/60 overflow-hidden">
          {rows.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => setEdit(r)} className="flex w-full items-center gap-3 px-3.5 py-3 text-left active:bg-muted">
                <Initials name={r.name} photo={r.photo} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{r.name}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">
                    {r.inAt ? <>{fmtTime(r.inAt)} – {r.outAt ? fmtTime(r.outAt) : "…"}{r.workMins ? ` · ${hours(r.workMins)}` : ""}{r.lateMins ? <span className="text-amber-700 dark:text-amber-400"> · {r.lateMins}m late</span> : ""}</>
                      : r.leaveName ?? r.offName ?? `Shift ${r.shift}`}
                  </span>
                </span>
                <StatePill s={r.state} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {d && missing.length > 0 && !isFuture && (
        <button type="button" disabled={bulk} onClick={markAllPresent} className={`${ghost} w-full`}>{bulk ? "Marking…" : `Mark ${missing.length} without a punch as present`}</button>
      )}
      {edit && <MarkSheet r={edit} date={date} onClose={() => setEdit(null)} onSaved={(t) => { setEdit(null); setMsg({ ok: true, text: t }); load(); }} onError={(t) => setMsg({ ok: false, text: t })} />}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </>
  );
}

const fromState = (s: TodayState): Status => (s === "half" ? "half" : s === "absent" || s === "notyet" ? "absent" : s === "leave" ? "leave" : "present");

function MarkSheet({ r, date, onClose, onSaved, onError }: { r: TodayRow; date: string; onClose: () => void; onSaved: (t: string) => void; onError: (t: string) => void }) {
  const [status, setStatus] = useState<Status>(r.inAt || r.state === "notyet" ? (r.state === "notyet" ? "present" : fromState(r.state)) : fromState(r.state));
  const [inTime, setIn] = useState(IST_HM(r.inAt) || (r.state === "notyet" || r.state === "absent" ? r.shift.split("–")[0] : ""));
  const [outTime, setOut] = useState(IST_HM(r.outAt));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(clear = false) {
    setBusy(true);
    const body = clear ? { employeeId: r.id, date, clear: true } : { employeeId: r.id, date, status, note, ...(status === "present" || status === "half" ? { inTime: inTime || null, outTime: outTime || null } : {}) };
    const res = await api("/api/hr/attendance", { method: "POST", body: JSON.stringify(body) });
    setBusy(false);
    if (res.ok) onSaved(clear ? "Back to their punches" : `${r.name} marked ${status === "half" ? "half day" : status}`); else onError(res.data.error ?? "Couldn't save");
  }
  return (
    <PhoneSheet title={r.name} onClose={onClose}>
      <div className="space-y-4 pb-2">
        <p className="-mt-2 text-sm text-muted-foreground">{fmtDay(date, { weekday: "long", day: "numeric", month: "long" })} · shift {r.shift}</p>
        {r.photo && (
          <div className="flex items-center gap-3 rounded-2xl bg-muted/60 p-3">
            <Initials name={r.name} photo={r.photo} size={56} />
            <div className="text-sm"><p className="font-semibold">Punched in {fmtTime(r.inAt)}</p>{r.site && <p className="flex items-center gap-1 text-muted-foreground"><MapPin className="w-3.5 h-3.5" />{r.site}</p>}</div>
          </div>
        )}
        <Seg label="Day" value={status} onChange={setStatus} items={[{ id: "present", label: "Present" }, { id: "half", label: "Half day" }, { id: "absent", label: "Absent" }, { id: "leave", label: "Leave" }]} />
        {(status === "present" || status === "half") && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="In"><input type="time" className={input} value={inTime} onChange={(e) => setIn(e.target.value)} /></Field>
            <Field label="Out"><input type="time" className={input} value={outTime} onChange={(e) => setOut(e.target.value)} /></Field>
          </div>
        )}
        <Field label="Note (optional)"><input className={input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Forgot to punch" maxLength={300} /></Field>
        <button type="button" disabled={busy} onClick={() => save()} className={`${primary} w-full`}>{busy ? "Saving…" : "Save"}</button>
        {(r.inAt || r.state !== "notyet") && <button type="button" disabled={busy} onClick={() => save(true)} className="w-full py-2 text-sm font-semibold text-muted-foreground">Clear this day</button>}
      </div>
    </PhoneSheet>
  );
}

// ── month register ───────────────────────────────────────────────────────────

type Cell = "present" | "half" | "absent" | "leave" | "unpaid" | "holiday" | "weekoff" | "notjoined" | "upcoming";
type Register = {
  month: string; daysInMonth: number; firstDow: number; inProgress: boolean; holidays: { date: string; name: string }[];
  rows: { id: string; name: string; code: string | null; designation: string | null; status: string; days: Cell[]; late: number[]; missedOut: number[];
    totals: { present: number; half: number; absent: number; leave: number; unpaid: number; off: number; paidDays: number; lateDays: number; otMins: number; workMins: number } }[];
};
const CODE: Record<Cell, string> = { present: "P", half: "½", absent: "A", leave: "L", unpaid: "U", holiday: "H", weekoff: "", notjoined: "", upcoming: "" };
const shiftMonth = (m: string, n: number) => { const d = new Date(m + "-01T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function MonthRegister({ month, setMonth, onPick }: { month: string; setMonth: (m: string) => void; onPick: (date: string, id: string) => void }) {
  const [d, setD] = useState<Register | null>(null);
  const [err, setErr] = useState("");
  const thisMonth = todayIst().slice(0, 7);
  useEffect(() => { setD(null); setErr(""); void api<Register>(`/api/hr/attendance/register?month=${month}`).then((r) => (r.ok ? setD(r.data) : setErr(r.data.error ?? "Couldn't load"))); }, [month]);
  const days = d ? Array.from({ length: d.daysInMonth }, (_, i) => i + 1) : [];
  const dow = (i: number) => d ? (d.firstDow + i - 1) % 7 : 0;
  const dateOf = (i: number) => `${month}-${String(i).padStart(2, "0")}`;
  const sum = (f: (t: Register["rows"][number]["totals"]) => number) => d?.rows.reduce((t, r) => t + f(r.totals), 0) ?? 0;
  const flagged = d?.rows.filter((r) => r.missedOut.length) ?? [];

  return (
    <>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Month before" className="m-press grid size-11 shrink-0 place-items-center rounded-2xl border border-border/70 bg-card"><ChevronLeft className="w-5 h-5" /></button>
        <label className="relative flex h-11 flex-1 items-center justify-center rounded-2xl border border-border/70 bg-card text-[15px] font-semibold">
          {monthLabel(month)}
          <input type="month" aria-label="Pick a month" value={month} max={thisMonth} onChange={(e) => e.target.value && setMonth(e.target.value)} className="absolute inset-0 opacity-0" />
        </label>
        <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= thisMonth} aria-label="Next month" className="m-press grid size-11 shrink-0 place-items-center rounded-2xl border border-border/70 bg-card disabled:opacity-40"><ChevronRight className="w-5 h-5" /></button>
        <a href={`/api/hr/attendance/register?month=${month}&format=csv`} className={`${ghost} !h-11 shrink-0 !px-3.5 !text-sm`} aria-label="Download as a spreadsheet"><Download className="w-4 h-4" /><span className="max-sm:hidden">Spreadsheet</span></a>
      </div>

      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      {!d && !err ? <div className="phone-card h-64 animate-pulse" /> : d && !d.rows.length ? <Empty icon={CalendarCheck} title="Nobody worked this month" text="Staff who were with you in this month show up here." /> : d && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[{ l: "Paid days", n: num(sum((t) => t.paidDays)) }, { l: "Absent days", n: num(sum((t) => t.absent + t.half / 2)), warn: true }, { l: "Late arrivals", n: num(sum((t) => t.lateDays)), warn: true }, { l: "Overtime", n: hours(sum((t) => t.otMins)) }].map((x) => (
              <div key={x.l} className="phone-card p-3"><p className="text-[12px] text-muted-foreground">{x.l}</p><p className={`text-lg font-bold tabular-nums ${x.warn && x.n !== "0" ? "text-amber-700 dark:text-amber-400" : ""}`}>{x.n}</p></div>
            ))}
          </div>
          {d.inProgress && <p className="text-xs text-muted-foreground">This month is still going: totals are up to today.</p>}

          <div className="phone-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-max min-w-full border-separate border-spacing-0 text-[12px]">
                <thead>
                  <tr className="text-muted-foreground">
                    <th scope="col" className="sticky left-0 z-10 min-w-[140px] border-b border-border/60 bg-card px-3 py-2 text-left font-semibold">Staff</th>
                    {days.map((i) => {
                      const hol = d.holidays.find((h) => h.date === dateOf(i));
                      return <th key={i} scope="col" title={hol?.name} className={`border-b border-border/60 px-0 py-1.5 text-center font-medium ${dow(i) === 0 || hol ? "text-violet-600 dark:text-violet-300" : ""}`}><span className="block text-[10px] opacity-70">{DOW[dow(i)].slice(0, 1)}</span>{i}</th>;
                    })}
                    {["Paid", "P", "A", "Leave", "Late", "OT"].map((h) => <th key={h} scope="col" className="border-b border-l border-border/60 px-2 py-2 text-right font-semibold">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {d.rows.map((r) => (
                    <tr key={r.id}>
                      <th scope="row" className="sticky left-0 z-10 max-w-[180px] border-b border-border/40 bg-card px-3 py-1.5 text-left font-normal">
                        <span className="block truncate text-[13px] font-semibold">{r.name}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">{[r.code, r.status === "left" ? "Left" : r.designation].filter(Boolean).join(" · ") || "–"}</span>
                      </th>
                      {r.days.map((k, i) => {
                        const day = i + 1, late = r.late.includes(day), noOut = r.missedOut.includes(day), clickable = k !== "notjoined" && k !== "upcoming" && dateOf(day) <= todayIst();
                        const what = `${r.name}, ${fmtDay(dateOf(day))}: ${k === "upcoming" ? "still to come" : DAY[k]?.label ?? k}${late ? ", late" : ""}${noOut ? ", no punch out" : ""}`;
                        return (
                          <td key={day} className="border-b border-border/40 p-0.5 text-center">
                            <button type="button" disabled={!clickable} onClick={() => onPick(dateOf(day), r.id)} title={what} aria-label={what}
                              className={`relative grid size-7 place-items-center rounded-md text-[11px] font-bold ${k === "upcoming" ? "border border-dashed border-border/70" : DAY[k]?.cls ?? ""} ${clickable ? "m-press" : ""}`}>
                              {CODE[k]}
                              {(late || noOut) && <span className={`absolute -right-0.5 -top-0.5 size-2 rounded-full ring-2 ring-card ${noOut ? "bg-red-500" : "bg-amber-400"}`} />}
                            </button>
                          </td>
                        );
                      })}
                      <td className="border-b border-l border-border/40 px-2 text-right font-semibold tabular-nums">{num(r.totals.paidDays)}</td>
                      <td className="border-b border-border/40 px-2 text-right tabular-nums">{num(r.totals.present + r.totals.half / 2)}</td>
                      <td className={`border-b border-border/40 px-2 text-right tabular-nums ${r.totals.absent + r.totals.unpaid ? "text-red-600 dark:text-red-400" : ""}`}>{num(r.totals.absent + r.totals.unpaid + r.totals.half / 2)}</td>
                      <td className="border-b border-border/40 px-2 text-right tabular-nums">{num(r.totals.leave)}</td>
                      <td className={`border-b border-border/40 px-2 text-right tabular-nums ${r.totals.lateDays ? "text-amber-700 dark:text-amber-400" : ""}`}>{r.totals.lateDays}</td>
                      <td className="border-b border-border/40 px-2 text-right tabular-nums">{r.totals.otMins ? hours(r.totals.otMins) : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            <span>P present</span><span>½ half day</span><span>A absent</span><span>L paid leave</span><span>U unpaid leave</span><span>H holiday</span><span>blank: weekly off</span>
            <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-amber-400" />late</span>
            <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-red-500" />no punch out</span>
            <span>Tap a day to fix it.</span>
          </p>
          {flagged.length > 0 && (
            <p className="rounded-2xl bg-red-50 px-3.5 py-2.5 text-[13px] text-red-800 dark:bg-red-500/10 dark:text-red-300">
              {flagged.length === 1 ? `${flagged[0].name} forgot` : `${flagged.length} people forgot`} to punch out on {flagged.reduce((t, r) => t + r.missedOut.length, 0)} day{flagged.reduce((t, r) => t + r.missedOut.length, 0) === 1 ? "" : "s"}. Their hours and overtime miss those days: tap the red-dotted days to add the time they left.
            </p>
          )}
        </>
      )}
    </>
  );
}
