"use client";

/** Attendance for any day: everyone's punches, and a sheet to fix a day by hand (missed punch, half day, leave). */
import { useCallback, useEffect, useState } from "react";
import { CalendarCheck, ChevronLeft, ChevronRight, MapPin } from "lucide-react";
import { ChipRow, PhoneSheet } from "@/components/mobile/ui";
import { api, addDays, Empty, Field, fmtDay, fmtTime, hours, Initials, input, Notice, Page, primary, ghost, Seg, StatePill, Title, todayIst, type Board, type TodayRow, type TodayState } from "./shared";

const IST_HM = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }) : "");
type Filter = "all" | "in" | "late" | "missing" | "away";
type Status = "present" | "half" | "absent" | "leave";

export function HrAttendance() {
  const [date, setDate] = useState(todayIst());
  const [d, setD] = useState<Board | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [edit, setEdit] = useState<TodayRow | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [bulk, setBulk] = useState(false);
  const load = useCallback(() => { void api<Board>(`/api/hr/attendance?date=${date}`).then((r) => r.ok && setD(r.data)); }, [date]);
  useEffect(() => { setD(null); load(); }, [load]);

  const rows = (d?.rows ?? []).filter((r) => filter === "all" ? true : filter === "in" ? ["in", "out", "half"].includes(r.state) : filter === "late" ? r.lateMins > 0 : filter === "missing" ? r.state === "absent" || r.state === "notyet" : r.state === "leave" || r.state === "off");
  const c = d?.counts;
  const missing = (d?.rows ?? []).filter((r) => r.state === "absent" || r.state === "notyet");
  const isFuture = date > todayIst();

  async function markAllPresent() {
    setBulk(true);
    for (const r of missing) await api("/api/hr/attendance", { method: "POST", body: JSON.stringify({ employeeId: r.id, date, status: "present" }) });
    setBulk(false); setMsg({ ok: true, text: `${missing.length} marked present` }); load();
  }

  return (
    <Page>
      <Title title="Attendance" />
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
    </Page>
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
