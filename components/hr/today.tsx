"use client";

/** HR Today: who's in, who's late or missing, and leave waiting for a yes or no. The owner's first screen. */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Award, Cake, Check, ChevronRight, Phone, Plane, UsersRound, X } from "lucide-react";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { api, Empty, Initials, Notice, Page, StatePill, STATE, Title, dateRange, fmtTime, todayIst, fmtDay, waLink, type Board, type LeaveRow, type TodayRow } from "./shared";

type Coming = { id: string; name: string; phone?: string | null; kind: "birthday" | "anniversary" | "leave"; date: string; years?: number; leaveName?: string; toDate?: string; half?: boolean };
type Data = Board & { pending: LeaveRow[]; coming: Coming[] };

export function HrToday() {
  const router = useRouter();
  const { user } = useCurrentUser();
  const [d, setD] = useState<Data | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => { void api<Data>("/api/hr/today").then((r) => (r.ok ? setD(r.data) : r.data.error?.includes("Only HR managers") ? router.replace("/hr/me") : setErr(r.data.error ?? "Couldn't load"))); }, [router]);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);

  async function decide(l: LeaveRow, status: "approved" | "rejected") {
    setD((x) => x && { ...x, pending: x.pending.filter((p) => p.id !== l.id) });
    const r = await api(`/api/hr/leave/${l.id}`, { method: "PATCH", body: JSON.stringify({ status }) });
    setMsg(r.ok ? { ok: true, text: status === "approved" ? `${l.name}'s leave approved` : `${l.name}'s leave declined` } : { ok: false, text: r.data.error ?? "Couldn't save" });
    load();
  }

  const h = new Date().getHours();
  const hello = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  const rows = d?.rows ?? [];
  const missing = rows.filter((r) => r.state === "absent" || r.state === "notyet");
  const inside = rows.filter((r) => ["in", "late", "out", "half"].includes(r.state)).sort((a, b) => (a.inAt ?? "").localeCompare(b.inAt ?? ""));
  const away = rows.filter((r) => r.state === "leave" || r.state === "off");
  const c = d?.counts;

  return (
    <Page>
      <Title eyebrow={`${hello}${user ? `, ${user.name.split(" ")[0]}` : ""} · ${fmtDay(todayIst(), { weekday: "long", day: "numeric", month: "long" })}`} title="Today" />
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}

      {/* The day in one card */}
      <section aria-label="Attendance today" className="rounded-3xl bg-[#0b1b3a] p-4 text-white shadow-[0_10px_30px_-12px_rgba(11,27,58,.6)] dark:border dark:border-white/10 dark:bg-[#0f2147] md:p-5">
        <div className="flex items-baseline justify-between text-[13px]"><span className="text-[#b6c3df]">In today</span><Link href="/hr/attendance" className="font-semibold text-[#93bbfd]">Attendance <ChevronRight className="inline w-3.5 h-3.5" /></Link></div>
        <div className="mt-1 font-heading text-[40px] font-extrabold leading-none tracking-tight tabular-nums">{c ? <>{c.in}<span className="text-[22px] text-[#7d8fb5]"> / {c.total - c.off}</span></> : "–"}</div>
        {c && c.total > 0 && (
          <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`${c.in} in, ${c.leave} on leave, ${c.absent} absent, ${c.notyet} not in yet`}>
            {[[c.in - c.late, "#34d399"], [c.late, "#fbbf24"], [c.leave, "#38bdf8"], [c.absent, "#f87171"], [c.notyet, "#475569"]].filter(([n]) => (n as number) > 0).map(([n, col], i) => <span key={i} style={{ flexGrow: n as number, backgroundColor: col as string }} />)}
          </div>
        )}
        <div className="mt-3 grid grid-cols-3 gap-2">
          {[{ l: "Late", n: c?.late, t: "text-amber-300" }, { l: "On leave", n: c?.leave, t: "text-sky-300" }, { l: c && c.notyet ? "Not in yet" : "Absent", n: c ? (c.notyet || c.absent) : undefined, t: "text-red-300" }].map((x) => (
            <div key={x.l} className="rounded-2xl bg-white/[.07] p-2.5"><span className={`block text-lg font-bold tabular-nums ${x.n ? x.t : ""}`}>{x.n ?? "–"}</span><span className="block text-[11px] text-[#b6c3df]">{x.l}</span></div>
          ))}
        </div>
      </section>

      {d && !rows.length && (
        <Empty icon={UsersRound} title="Add your staff to start" text="Add each person once with their salary. They can then punch in from their phone.">
          <Link href="/hr/staff/new" className="m-press inline-flex h-11 items-center rounded-2xl bg-indigo-600 px-5 text-sm font-semibold text-white">Add staff</Link>
        </Empty>
      )}

      {/* Leave waiting for a decision */}
      {!!d?.pending.length && (
        <section>
          <h2 className="m-group-label">Leave to approve · {d.pending.length}</h2>
          <ul className="phone-card divide-y divide-border/60 overflow-hidden">
            {d.pending.map((l) => (
              <li key={l.id} className="flex items-center gap-3 px-3.5 py-3">
                <Initials name={l.name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold">{l.name}</p>
                  <p className="truncate text-[13px] text-muted-foreground">{l.typeName} · {dateRange(l.fromDate, l.toDate, l.half)}{l.days > 1 ? ` · ${l.days} days` : ""}</p>
                  {l.reason && <p className="truncate text-[13px] text-muted-foreground">“{l.reason}”</p>}
                </div>
                <button type="button" onClick={() => decide(l, "rejected")} aria-label={`Decline ${l.name}'s leave`} className="m-press grid size-10 place-items-center rounded-full bg-muted text-muted-foreground"><X className="w-[18px] h-[18px]" /></button>
                <button type="button" onClick={() => decide(l, "approved")} aria-label={`Approve ${l.name}'s leave`} className="m-press grid size-10 place-items-center rounded-full bg-emerald-600 text-white"><Check className="w-[18px] h-[18px]" strokeWidth={2.5} /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {missing.length > 0 && (
        <section>
          <h2 className="m-group-label !text-red-600 dark:!text-red-400">{missing.some((r) => r.state === "notyet") ? "Not in yet" : "Absent"} · {missing.length}</h2>
          <ul className="phone-card divide-y divide-border/60 overflow-hidden">{missing.map((r) => <PersonRow key={r.id} r={r} call />)}</ul>
        </section>
      )}
      {inside.length > 0 && (
        <section>
          <h2 className="m-group-label">At work · {inside.length}</h2>
          <ul className="phone-card divide-y divide-border/60 overflow-hidden">{inside.map((r) => <PersonRow key={r.id} r={r} />)}</ul>
        </section>
      )}
      {away.length > 0 && (
        <section>
          <h2 className="m-group-label">Away · {away.length}</h2>
          <ul className="phone-card divide-y divide-border/60 overflow-hidden">{away.map((r) => <PersonRow key={r.id} r={r} />)}</ul>
        </section>
      )}
      {!!d?.coming?.length && (
        <section>
          <h2 className="m-group-label">Coming up this week</h2>
          <ul className="phone-card divide-y divide-border/60 overflow-hidden">{d.coming.map((x) => <ComingRow key={`${x.kind}-${x.id}-${x.date}`} x={x} />)}</ul>
        </section>
      )}
      {!d && <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="phone-card h-20 animate-pulse" />)}</div>}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function PersonRow({ r, call }: { r: TodayRow; call?: boolean }) {
  const sub = r.state === "leave" ? r.leaveName : r.state === "off" ? r.offName
    : r.inAt ? `In ${fmtTime(r.inAt)}${r.outAt ? ` · out ${fmtTime(r.outAt)}` : ""}${r.lateMins ? ` · ${r.lateMins} min late` : ""}${r.site ? ` · ${r.site}` : ""}`
    : `Shift ${r.shift}`;
  return (
    <li className="flex items-center gap-3 px-3.5 py-3">
      <Link href={`/hr/staff/${r.id}`} className="flex min-w-0 flex-1 items-center gap-3">
        <span className="relative">
          <Initials name={r.name} photo={r.photo} />
          <span className={`absolute -bottom-0.5 -right-0.5 size-3.5 rounded-full ring-2 ring-card ${STATE[r.state].dot}`} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold">{r.name}</span>
          <span className={`block truncate text-[13px] ${r.lateMins && r.inAt ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>{sub}</span>
        </span>
      </Link>
      {call && r.phone ? <a href={`tel:${r.phone}`} aria-label={`Call ${r.name}`} className="m-press grid size-10 shrink-0 place-items-center rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300"><Phone className="w-[18px] h-[18px]" /></a> : <StatePill s={r.state} />}
    </li>
  );
}

const COMING = {
  birthday: { icon: Cake, cls: "bg-pink-50 text-pink-600 dark:bg-pink-500/15 dark:text-pink-300" },
  anniversary: { icon: Award, cls: "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300" },
  leave: { icon: Plane, cls: "bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300" },
};
function ComingRow({ x }: { x: Coming }) {
  const today = todayIst(), { icon: Icon, cls } = COMING[x.kind];
  const when = x.date === today ? "Today" : fmtDay(x.date);
  const what = x.kind === "birthday" ? `Birthday · ${when}` : x.kind === "anniversary" ? `${x.years} year${x.years === 1 ? "" : "s"} with you · ${when}` : `${x.leaveName} · ${dateRange(x.date, x.toDate ?? x.date, x.half)}`;
  const wish = x.kind === "birthday" ? `Happy birthday, ${x.name.split(" ")[0]}!` : x.kind === "anniversary" ? `Congratulations on ${x.years} year${x.years === 1 ? "" : "s"} with us, ${x.name.split(" ")[0]}!` : null;
  return (
    <li className="flex items-center gap-3 px-3.5 py-3">
      <Link href={`/hr/staff/${x.id}`} className="flex min-w-0 flex-1 items-center gap-3">
        <span className={`grid size-10 shrink-0 place-items-center rounded-full ${cls}`}><Icon className="w-[18px] h-[18px]" /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold">{x.name}</span>
          <span className={`block truncate text-[13px] ${x.date === today && x.kind !== "leave" ? "font-semibold text-pink-600 dark:text-pink-300" : "text-muted-foreground"}`}>{what}</span>
        </span>
      </Link>
      {wish && x.date === today && x.phone && <a href={waLink(x.phone, wish)} target="_blank" rel="noopener noreferrer" className="m-press inline-flex h-9 shrink-0 items-center rounded-full bg-emerald-600 px-3.5 text-[13px] font-semibold text-white">Wish</a>}
    </li>
  );
}
