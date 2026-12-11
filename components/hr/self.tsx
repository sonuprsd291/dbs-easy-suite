"use client";

/**
 * A staff member's own HR, on their phone: one big button to punch in or out (selfie + location),
 * this month at a glance, leave, and payslips. Used inside the app (/hr/me) and from the private link (/s/<token>).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, Camera, Check, ChevronRight, Clock, Fingerprint, IndianRupee, Loader2, LogOut, MapPin, Plane } from "lucide-react";
import { PhoneSheet } from "@/components/mobile/ui";
import { LeaveForm } from "./leave";
import { PayslipView } from "./payroll";
import { api, DAY, DOW, dateRange, fmtDay, fmtTime, hours, monthLabel, Notice, type SlipData } from "./shared";

type Att = { date: string; status: string; inAt: string | null; outAt: string | null; lateMins: number; workMins: number; otMins: number; site: string | null };
type View = {
  linked: boolean;
  employee: { id: string; name: string; designation: string | null; code: string | null };
  shift: { name: string; start: string; end: string }; date: string; off: "holiday" | "weekoff" | null; holidayName: string | null;
  rules: { selfie: boolean; wifi: boolean; onSite: boolean; sites: { name: string; lat: number; lng: number; radius: number }[] };
  today: Att | null;
  month: { month: string; days: string[]; present: number; late: number; absent: number; leave: number; records: Att[] };
  leaveTypes: { id: string; name: string; paid: boolean }[]; balances: { id: string; name: string; left: number | null; available?: number | null; pending?: number; used: number; perYear: number }[];
  leaves: { id: string; typeId: string; fromDate: string; toDate: string; half: boolean; days: number; status: string; reason: string | null }[];
  holidays: { date: string; name: string }[]; payslips: { id: string; month: string; net: number; gross: number }[];
};

/** `base`: "/api/hr/me" inside the app, or "/api/pub-staff/<token>" from the link. */
export function SelfService({ base, publicLink }: { base: string; publicLink?: boolean }) {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sheet, setSheet] = useState<"leave" | "slip" | null>(null);
  const [slip, setSlip] = useState<{ d: SlipData; month: string; company?: { name: string; address: string | null } } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    void api<View & { linked: boolean }>(base).then((r) => (r.ok ? (r.data.linked === false ? setErr("unlinked") : setV(r.data)) : setErr(r.data.error ?? "Couldn't load")));
  }, [base]);
  useEffect(load, [load]);

  const openSlip = useCallback(async (id: string) => {
    const r = await api<{ slip: { data: SlipData; month: string }; company: { name: string; address: string | null } }>(publicLink ? `${base}?payslip=${id}` : `/api/hr/payslip/${id}`);
    if (r.ok) { setSlip({ d: r.data.slip.data, month: r.data.slip.month, company: r.data.company }); setSheet("slip"); } else setMsg({ ok: false, text: r.data.error ?? "Couldn't open the payslip" });
  }, [base, publicLink]);
  // Opened from a "your payslip" WhatsApp message
  useEffect(() => { const id = new URLSearchParams(window.location.search).get("payslip"); if (id) void openSlip(id); }, [openSlip]);

  if (err === "unlinked") return (
    <div className="phone-card mx-auto max-w-sm px-6 py-10 text-center">
      <Fingerprint className="mx-auto w-10 h-10 text-muted-foreground" />
      <p className="mt-3 font-semibold">You aren&apos;t set up in HR yet</p>
      <p className="mt-1 text-sm text-muted-foreground">Ask HR to add you and link your login. Then you can punch in here.</p>
    </div>
  );
  if (err) return <p role="alert" className="phone-card p-6 text-center text-sm text-red-600">{err}</p>;
  if (!v) return <div className="space-y-4"><div className="phone-card h-72 animate-pulse" /><div className="phone-card h-40 animate-pulse" /></div>;

  const firstDow = new Date(v.month.month + "-01T00:00:00Z").getUTCDay();
  const pending = v.leaves.filter((l) => l.status === "pending");

  return (
    <div className="space-y-5">
      <header>
        <p className="text-[13px] text-muted-foreground">{fmtDay(v.date, { weekday: "long", day: "numeric", month: "long" })}</p>
        <h1 className="font-heading text-[28px] font-extrabold leading-tight tracking-tight">Hi, {v.employee.name.split(" ")[0]}</h1>
        <p className="text-[13px] text-muted-foreground">{v.shift.name} shift · {v.shift.start}–{v.shift.end}</p>
      </header>

      <PunchCard v={v} busy={busy} setBusy={setBusy} base={base} publicLink={publicLink} onDone={(t) => { setMsg({ ok: true, text: t }); load(); }} onError={(t) => setMsg({ ok: false, text: t })} />

      {/* This month */}
      <section className="phone-card p-4">
        <div className="flex items-baseline justify-between"><h2 className="font-semibold">{monthLabel(v.month.month)}</h2><span className="text-xs text-muted-foreground">so far</span></div>
        <div className="mt-3 grid grid-cols-4 gap-2 text-center">
          {[["Present", v.month.present, ""], ["Late", v.month.late, "text-amber-600"], ["Absent", v.month.absent, "text-red-600"], ["Leave", v.month.leave, "text-sky-600"]].map(([l, n, c]) => (
            <div key={l as string} className="rounded-2xl bg-muted/60 py-2"><span className={`block text-lg font-bold tabular-nums ${n ? c : ""}`}>{n as number}</span><span className="text-[11px] text-muted-foreground">{l as string}</span></div>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[11px]">
          {DOW.map((d) => <span key={d} className="text-muted-foreground">{d[0]}</span>)}
          {Array.from({ length: firstDow }, (_, i) => <span key={`b${i}`} />)}
          {v.month.days.map((k, i) => {
            const d = `${v.month.month}-${String(i + 1).padStart(2, "0")}`, future = d > v.date;
            return <span key={i} title={DAY[k]?.label} className={`grid aspect-square place-items-center rounded-lg font-semibold ${future ? "text-muted-foreground/60" : DAY[k]?.cls ?? ""} ${d === v.date ? "ring-2 ring-indigo-500 ring-offset-1 ring-offset-card" : ""}`}>{i + 1}</span>;
          })}
        </div>
      </section>

      {/* Leave */}
      <section>
        <div className="flex items-baseline justify-between"><h2 className="m-group-label">Leave</h2><button type="button" onClick={() => setSheet("leave")} className="text-[13px] font-semibold text-indigo-600 dark:text-indigo-400">Ask for leave</button></div>
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
          {v.balances.filter((b) => b.perYear).map((b) => (
            <div key={b.id} className="phone-card min-w-[120px] shrink-0 p-3"><p className="text-[13px] text-muted-foreground">{b.name}</p><p className="text-xl font-bold tabular-nums">{b.available ?? b.left}<span className="text-sm font-medium text-muted-foreground"> left</span></p>{!!b.pending && <p className="text-[11px] text-muted-foreground">{b.pending} waiting</p>}</div>
          ))}
        </div>
        {v.leaves.length > 0 && (
          <ul className="phone-card mt-2.5 divide-y divide-border/60 overflow-hidden">
            {v.leaves.slice(0, 6).map((l) => (
              <li key={l.id} className="flex items-center gap-3 px-3.5 py-3">
                <span className="grid size-10 place-items-center rounded-full bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300"><Plane className="w-[18px] h-[18px]" /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{v.leaveTypes.find((t) => t.id === l.typeId)?.name ?? "Leave"}</span><span className="block truncate text-[13px] text-muted-foreground">{dateRange(l.fromDate, l.toDate, l.half)}</span></span>
                {l.status === "pending"
                  ? <button type="button" onClick={async () => { const r = publicLink ? await api(base, { method: "POST", body: JSON.stringify({ action: "cancel", id: l.id }) }) : await api(`/api/hr/leave/${l.id}`, { method: "PATCH", body: JSON.stringify({ status: "cancelled" }) }); if (r.ok) load(); }} className="rounded-full bg-muted px-3 py-1.5 text-xs font-semibold">Cancel</button>
                  : <span className={`text-xs font-semibold ${l.status === "approved" ? "text-emerald-600" : "text-muted-foreground"}`}>{l.status === "approved" ? "Approved" : l.status === "rejected" ? "Declined" : "Cancelled"}</span>}
              </li>
            ))}
          </ul>
        )}
        {pending.length > 0 && <p className="mt-2 px-1 text-xs text-muted-foreground">{pending.length} waiting for HR to approve.</p>}
      </section>

      {v.payslips.length > 0 && (
        <section>
          <h2 className="m-group-label">Payslips</h2>
          <ul className="phone-card divide-y divide-border/60 overflow-hidden">
            {v.payslips.map((p) => (
              <li key={p.id}><button type="button" onClick={() => openSlip(p.id)} className="flex w-full items-center gap-3 px-3.5 py-3 text-left active:bg-muted">
                <span className="grid size-10 place-items-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"><IndianRupee className="w-[18px] h-[18px]" /></span>
                <span className="flex-1 text-[15px] font-semibold">{monthLabel(p.month)}</span><span className="font-semibold tabular-nums">₹{(p.net / 100).toLocaleString("en-IN")}</span><ChevronRight className="w-4 h-4 text-muted-foreground/60" />
              </button></li>
            ))}
          </ul>
        </section>
      )}

      {v.holidays.length > 0 && (
        <section>
          <h2 className="m-group-label">Coming holidays</h2>
          <ul className="phone-card divide-y divide-border/60 overflow-hidden">
            {v.holidays.map((h) => <li key={h.date} className="flex items-center gap-3 px-3.5 py-3"><CalendarDays className="w-[18px] h-[18px] text-violet-600" /><span className="flex-1">{h.name}</span><span className="text-sm text-muted-foreground">{fmtDay(h.date)}</span></li>)}
          </ul>
        </section>
      )}

      {sheet === "leave" && (
        <PhoneSheet title="Ask for leave" onClose={() => setSheet(null)}>
          <LeaveForm busy={busy} types={v.leaveTypes.map((t) => ({ id: t.id, name: t.name, left: (() => { const b = v.balances.find((x) => x.id === t.id && x.perYear); return b ? b.available ?? b.left : null; })() }))}
            onSubmit={async (b) => {
              setBusy(true);
              const r = publicLink ? await api(base, { method: "POST", body: JSON.stringify({ action: "leave", ...b }) }) : await api("/api/hr/leave", { method: "POST", body: JSON.stringify(b) });
              setBusy(false);
              if (r.ok) { setSheet(null); setMsg({ ok: true, text: "Sent to HR for approval" }); load(); } else setMsg({ ok: false, text: r.data.error ?? "Couldn't send" });
            }} />
        </PhoneSheet>
      )}
      {sheet === "slip" && slip && <PhoneSheet title={`Payslip · ${monthLabel(slip.month)}`} onClose={() => setSheet(null)}><div className="pb-2"><PayslipView d={slip.d} month={slip.month} company={slip.company} /></div></PhoneSheet>}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </div>
  );
}

/** The big round button. In → selfie (if asked) + location → saved. */
function PunchCard({ v, busy, setBusy, base, publicLink, onDone, onError }: { v: View; busy: boolean; setBusy: (b: boolean) => void; base: string; publicLink?: boolean; onDone: (t: string) => void; onError: (t: string) => void }) {
  const [clock, setClock] = useState("");
  const [step, setStep] = useState("");
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { const t = () => setClock(new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).toLowerCase()); t(); const i = setInterval(t, 15000); return () => clearInterval(i); }, []);
  const t = v.today, inNow = !!t?.inAt && !t?.outAt, done = !!t?.outAt;
  const label = done ? "Punch out again" : inNow ? "Punch out" : "Punch in";

  async function go(photo?: string) {
    setBusy(true);
    setStep(v.rules.onSite ? "Finding where you are…" : "Saving…");
    const pos = await locate();
    if (v.rules.onSite && !pos) { setBusy(false); setStep(""); onError("Turn on location for this site, then try again"); return; }
    setStep("Saving…");
    const body = { lat: pos?.lat, lng: pos?.lng, accuracy: pos?.acc, photo };
    const r = publicLink ? await api<{ did: string }>(base, { method: "POST", body: JSON.stringify({ action: "punch", ...body }) }) : await api<{ did: string }>(base, { method: "POST", body: JSON.stringify(body) });
    setBusy(false); setStep("");
    if (r.ok) { navigator.vibrate?.(30); onDone(r.data.did === "in" ? "Punched in. Have a good day!" : "Punched out. See you tomorrow!"); } else onError(r.data.error ?? "Couldn't punch in");
  }
  async function onPhoto(f: File | undefined) {
    if (!f) return;
    setBusy(true); setStep("Getting your photo ready…");
    const data = await shrink(f).catch(() => null);
    if (!data) { setBusy(false); setStep(""); onError("Couldn't read that photo. Try again."); return; }
    await go(data);
  }

  return (
    <section className={`relative overflow-hidden rounded-[28px] p-5 text-white shadow-[0_16px_40px_-18px_rgba(11,27,58,.7)] ${inNow ? "bg-gradient-to-br from-emerald-600 to-teal-700" : "bg-[#0b1b3a] dark:bg-[#0f2147]"}`}>
      <div className="flex items-center justify-between text-[13px] text-white/75">
        <span className="inline-flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" />{clock}</span>
        {v.off && !t?.inAt ? <span>{v.off === "holiday" ? v.holidayName ?? "Holiday" : "Your day off"}</span> : t?.site ? <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{t.site}</span> : null}
      </div>
      <div className="mt-5 flex flex-col items-center">
        <button type="button" disabled={busy} aria-label={label}
          onClick={() => (v.rules.selfie ? file.current?.click() : void go())}
          className="m-press relative grid size-40 place-items-center rounded-full bg-white/10 ring-1 ring-white/25 transition-transform active:scale-95 disabled:opacity-80">
          <span className={`absolute inset-3 rounded-full ${inNow ? "bg-white text-emerald-700" : "bg-white text-[#0b1b3a]"} grid place-items-center shadow-xl`}>
            {busy ? <Loader2 className="w-10 h-10 animate-spin" /> : done ? <Check className="w-11 h-11" strokeWidth={2.5} /> : inNow ? <LogOut className="w-10 h-10" /> : v.rules.selfie ? <Camera className="w-10 h-10" /> : <Fingerprint className="w-11 h-11" />}
          </span>
          {!busy && !done && <span className="absolute inset-0 animate-ping rounded-full bg-white/10 [animation-duration:2.4s]" />}
        </button>
        <p className="mt-4 font-heading text-xl font-extrabold">{busy ? step : done ? "Done for today" : label}</p>
        <p className="mt-1 text-[13px] text-white/75">
          {t?.inAt ? <>In {fmtTime(t.inAt)}{t.outAt ? ` · Out ${fmtTime(t.outAt)} · ${hours(t.workMins)}` : ""}{t.lateMins ? ` · ${t.lateMins} min late` : ""}</>
            : v.rules.selfie ? "Tap to take a selfie and punch in" : "Tap to punch in"}
          {!t?.outAt && v.rules.wifi && <span className="mt-1 block text-white/60">Connect to the office Wi-Fi first</span>}
        </p>
      </div>
      <input ref={file} type="file" accept="image/*" capture="user" className="hidden" onChange={(e) => { void onPhoto(e.target.files?.[0]); e.target.value = ""; }} />
    </section>
  );
}

/** Location if the phone gives it within a few seconds (punching still works without it unless the business asks for it). */
function locate(): Promise<{ lat: number; lng: number; acc: number } | null> {
  return new Promise((res) => {
    if (!("geolocation" in navigator)) return res(null);
    const t = setTimeout(() => res(null), 9000);
    navigator.geolocation.getCurrentPosition((p) => { clearTimeout(t); res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }); }, () => { clearTimeout(t); res(null); }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 });
  });
}

/** Photo → small JPEG (about 480 px, 40–80 KB) so punching works on slow data. */
async function shrink(f: File): Promise<string> {
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const s = Math.min(1, 480 / Math.max(img.width, img.height));
    const c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.72);
  } finally { URL.revokeObjectURL(url); }
}

