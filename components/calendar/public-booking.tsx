"use client";

/**
 * The page customers open from a booking link (no login): pick a day, pick a time, say who you are, done.
 * In the business's own colours and logo. Times are India time.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Question } from "@/lib/calendar-db";
import { trackFrom } from "@/lib/booking-track";
import { ArrowLeft, CalendarCheck, CalendarClock, CalendarPlus, ChevronLeft, ChevronRight, Clock, Loader2, MapPin, UserRound, Video } from "lucide-react";

type Brand = { name: string; color: string; logo?: string | null };
/** Two weeks of open times */
type Times = { today: string; last: string; from: string; days: { date: string; slots: string[] }[] };
type Page = Times & {
  brand: Brand;
  type: { name: string; description: string | null; duration: number; location: string | null; video: boolean; color: string; askPhone: boolean; questions: Question[]; host: string | null };
};
type Done = { start: string; end: string; manage: string; location: string | null; link: string | null; emailed?: boolean };

const IST = { timeZone: "Asia/Kolkata" } as const;
const dayLabel = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { ...o, timeZone: "UTC" });
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { ...IST, hour: "numeric", minute: "2-digit" }).toLowerCase();
const longWhen = (s: string, e: string) => `${new Date(s).toLocaleDateString("en-IN", { ...IST, weekday: "long", day: "numeric", month: "long" })}, ${time(s)} – ${time(e)}`;
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const gcal = (title: string, s: string, e: string, where: string | null) => {
  const f = (x: string) => new Date(x).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${f(s)}/${f(e)}${where ? `&location=${encodeURIComponent(where)}` : ""}`;
};
const field = "h-12 w-full rounded-2xl border border-border/70 bg-card px-4 text-[16px] outline-none focus:ring-2";

export function PublicBooking({ slug }: { slug: string }) {
  const [page, setPage] = useState<Page | null>(null);
  const [missing, setMissing] = useState(false);
  const [slot, setSlot] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (start: string | null) => {
    setLoading(true);
    const r = await fetch(`/api/pub-book/${encodeURIComponent(slug)}?days=14${start ? `&from=${start}` : ""}`, { cache: "no-store" }).catch(() => null);
    setLoading(false);
    if (!r || !r.ok) { setMissing(true); return; }
    setPage((await r.json()) as Page);
  }, [slug]);
  useEffect(() => { void load(null); }, [load]);
  useEffect(() => { if (page) document.title = `${page.type.name} · ${page.brand.name}`; }, [page]);

  const accent = page?.brand.color || "#2563eb";

  if (missing) return <Shell><div className="phone-card p-8 text-center pop-in"><span className="empty-icon"><CalendarCheck className="w-6 h-6" /></span><p className="font-semibold">This booking page isn&apos;t available</p><p className="mt-1 text-sm text-muted-foreground">The link may have changed. Please ask for a new one.</p></div></Shell>;
  if (!page) return <Shell><div className="phone-card h-96 animate-pulse" /></Shell>;

  return (
    <Shell brand={page.brand}>
      <div className="phone-card overflow-hidden pop-in">
        <div className="h-1.5" style={{ backgroundColor: page.type.color || accent }} />
        <div className="space-y-2 p-5">
          <h1 className="font-heading text-[26px] font-extrabold leading-tight tracking-tight">{page.type.name}</h1>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><Clock className="w-4 h-4" />{page.type.duration} min</span>
            {page.type.video && <span className="inline-flex items-center gap-1.5"><Video className="w-4 h-4" />Video call</span>}
            {page.type.location && <span className="inline-flex items-center gap-1.5"><MapPin className="w-4 h-4" />{page.type.location}</span>}
            {page.type.host && <span className="inline-flex items-center gap-1.5"><UserRound className="w-4 h-4" />With {page.type.host}</span>}
          </p>
          {page.type.description && <p className="whitespace-pre-wrap text-[15px]">{page.type.description}</p>}
        </div>
      </div>

      {done ? <Confirmed page={page} done={done} accent={accent} /> : slot ? (
        <Details page={page} slot={slot} slug={slug} accent={accent} onBack={() => setSlot(null)} onDone={setDone} onTaken={() => { setSlot(null); void load(page.from); }} />
      ) : (
        <PickTime times={page} accent={accent} loading={loading} onFrom={(d) => void load(d)} onPick={setSlot} />
      )}
    </Shell>
  );
}

/** Pick a day, then a time. Opens on the first day with a free time. */
function PickTime({ times, accent, loading, onFrom, onPick }: { times: Times; accent: string; loading: boolean; onFrom: (d: string) => void; onPick: (at: string) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const open = times.days.filter((d) => d.slots.length);
  const cur = open.find((d) => d.date === picked) ?? open[0];
  const day = cur?.date ?? null, slots = cur?.slots ?? [];
  const canBack = times.from > times.today, canOn = addDays(times.from, 14) <= times.last;
  return (
    <div className="space-y-4 fade-in-fast">
      <section className="phone-card space-y-3 p-4">
        <div className="flex items-center justify-between">
          <p className="font-semibold">{day ? dayLabel(day, { month: "long", year: "numeric" }) : "Pick a day"}</p>
          <div className="flex gap-1">
            <button type="button" aria-label="Earlier days" disabled={!canBack || loading} onClick={() => onFrom(addDays(times.from, -14))} className="m-press grid size-9 place-items-center rounded-full bg-muted disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button>
            <button type="button" aria-label="Later days" disabled={!canOn || loading} onClick={() => onFrom(addDays(times.from, 14))} className="m-press grid size-9 place-items-center rounded-full bg-muted disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
          </div>
        </div>
        <div className={`grid grid-cols-7 gap-1.5 transition-opacity ${loading ? "opacity-50" : ""}`}>
          {times.days.map((d) => {
            const free = d.slots.length > 0, on = d.date === day;
            return (
              <button key={d.date} type="button" disabled={!free} onClick={() => setPicked(d.date)} aria-pressed={on} aria-label={`${dayLabel(d.date, { weekday: "long", day: "numeric", month: "long" })}${free ? "" : ", fully booked"}`}
                className={`m-press flex flex-col items-center rounded-2xl py-2 transition-colors disabled:opacity-35 ${on ? "text-white shadow-md" : free ? "bg-muted/60 hover:bg-muted" : ""}`}
                style={on ? { backgroundColor: accent } : undefined}>
                <span className="text-[11px] font-semibold uppercase opacity-80">{dayLabel(d.date, { weekday: "short" }).slice(0, 3)}</span>
                <span className="text-[17px] font-bold tabular-nums">{Number(d.date.slice(8))}</span>
                <span className={`mt-0.5 size-1 rounded-full ${free ? "" : "opacity-0"}`} style={{ backgroundColor: on ? "#fff" : accent }} />
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-2">
        <p className="px-1 text-[13px] font-semibold text-muted-foreground">{day ? `${dayLabel(day, { weekday: "long", day: "numeric", month: "long" })} · India time` : "No free times in these two weeks"}</p>
        {day && slots.length > 0 ? (
          <div key={day} className="grid grid-cols-3 gap-2 sm:grid-cols-4 fade-in-fast">
            {slots.map((s) => (
              <button key={s} type="button" onClick={() => onPick(s)} className="m-press h-12 rounded-2xl border-2 bg-card text-[15px] font-semibold tabular-nums transition-colors hover:text-white"
                style={{ borderColor: `color-mix(in oklab, ${accent} 45%, transparent)`, color: accent }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = accent; e.currentTarget.style.color = "#fff"; }} onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = ""; e.currentTarget.style.color = accent; }}>
                {time(s)}
              </button>
            ))}
          </div>
        ) : !day && canOn ? (
          <button type="button" onClick={() => onFrom(addDays(times.from, 14))} className="phone-card w-full p-4 text-[15px] font-semibold" style={{ color: accent }}>See the next two weeks</button>
        ) : null}
      </section>
    </div>
  );
}

function Details({ page, slot, slug, accent, onBack, onDone, onTaken }: { page: Page; slot: string; slug: string; accent: string; onBack: () => void; onDone: (d: Done) => void; onTaken: () => void }) {
  const [f, setF] = useState({ name: "", email: "", phone: "", notes: "", website: "" });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus({ preventScroll: true }); }, []);
  const end = new Date(Date.parse(slot) + page.type.duration * 60000).toISOString();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const missed = page.type.questions.find((q) => q.required && !answers[q.id]?.trim());
    if (missed) { setErr(`Please answer: ${missed.label}`); return; }
    setBusy(true); setErr("");
    const r = await fetch(`/api/pub-book/${encodeURIComponent(slug)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...f, answers, at: slot, track: trackFrom(window.location.href, document.cookie, document.referrer) }) }).catch(() => null);
    setBusy(false);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (r?.ok && d.start) { onDone(d as Done); return; }
    if (r?.status === 409) { onTaken(); return; }
    setErr(d.error ?? "Something went wrong. Please try again.");
  }
  const ring = { ["--tw-ring-color" as string]: accent };
  return (
    <form onSubmit={submit} className="phone-card space-y-4 p-5 sheet-up md:[animation:pop-in_.18s_cubic-bezier(.22,1,.36,1)_backwards]">
      <button type="button" onClick={onBack} className="-ml-1 inline-flex items-center gap-1 text-[14px] font-semibold" style={{ color: accent }}><ArrowLeft className="w-4 h-4" /> Change time</button>
      <div className="rounded-2xl p-3.5 text-[15px] font-semibold" style={{ backgroundColor: `color-mix(in oklab, ${accent} 10%, transparent)` }}>{longWhen(slot, end)} <span className="font-normal text-muted-foreground">(India time)</span></div>
      <label className="block"><span className="mb-1.5 block text-[13px] font-semibold text-muted-foreground">Your name</span><input ref={first} className={field} style={ring} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" maxLength={120} required /></label>
      <label className="block"><span className="mb-1.5 block text-[13px] font-semibold text-muted-foreground">Email</span><input className={field} style={ring} type="email" inputMode="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="email" maxLength={200} required /></label>
      {page.type.askPhone && <label className="block"><span className="mb-1.5 block text-[13px] font-semibold text-muted-foreground">Phone (WhatsApp)</span><input className={field} style={ring} type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} autoComplete="tel" maxLength={30} required placeholder="+91" /></label>}
      {page.type.questions.map((q) => {
        const label = <span className="mb-1.5 block text-[13px] font-semibold text-muted-foreground">{q.label}{q.required ? "" : " (optional)"}</span>;
        const val = answers[q.id] ?? "", put = (v: string) => { setErr(""); setAnswers((x) => ({ ...x, [q.id]: v })); };
        if (q.kind === "choice") return (
          <div key={q.id} role="radiogroup" aria-label={q.label}>{label}
            <div className="flex flex-wrap gap-2">{q.options.map((o) => <button key={o} type="button" role="radio" aria-checked={val === o} onClick={() => put(val === o ? "" : o)} className={`m-press min-h-11 rounded-2xl border-2 px-4 py-2 text-left text-[15px] font-semibold ${val === o ? "text-white" : "border-border/70 bg-card"}`} style={val === o ? { backgroundColor: accent, borderColor: accent } : undefined}>{o}</button>)}</div>
          </div>
        );
        return <label key={q.id} className="block">{label}{q.kind === "long"
          ? <textarea className={`${field} h-24 py-3`} style={ring} value={val} onChange={(e) => put(e.target.value)} maxLength={1000} required={q.required} />
          : <input className={field} style={ring} value={val} onChange={(e) => put(e.target.value)} maxLength={300} required={q.required} />}</label>;
      })}
      <label className="block"><span className="mb-1.5 block text-[13px] font-semibold text-muted-foreground">Anything we should know? (optional)</span><textarea className={`${field} h-24 py-3`} style={ring} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} maxLength={1000} /></label>
      <input tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px] h-0 w-0 opacity-0" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} name="website" />
      {err && <p role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:bg-red-500/15 dark:text-red-300">{err}</p>}
      <button type="submit" disabled={busy} className="m-press flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold text-white shadow-md disabled:opacity-60" style={{ backgroundColor: accent }}>
        {busy && <Loader2 className="w-4 h-4 animate-spin" />}{busy ? "Booking…" : "Confirm booking"}
      </button>
    </form>
  );
}

function Confirmed({ page, done, accent }: { page: Page; done: Done; accent: string }) {
  return (
    <div className="phone-card space-y-4 p-6 text-center pop-in">
      <span className="mx-auto grid size-16 place-items-center rounded-full text-white shadow-lg" style={{ backgroundColor: accent }}><CalendarCheck className="w-8 h-8" /></span>
      <div><p className="font-heading text-[22px] font-extrabold">You&apos;re booked</p><p className="mt-1 text-[15px]">{longWhen(done.start, done.end)}</p><p className="text-[13px] text-muted-foreground">India time{done.emailed ? " · details sent to your email" : ""}</p></div>
      {done.link && <a href={done.link} target="_blank" rel="noopener noreferrer" className="m-press flex h-12 items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold text-white" style={{ backgroundColor: accent }}><Video className="w-5 h-5" /> Video call link</a>}
      {done.location && <p className="inline-flex items-center gap-1.5 text-[14px] text-muted-foreground"><MapPin className="w-4 h-4" />{done.location}</p>}
      <div className="grid gap-2">
        <a href={gcal(`${page.type.name} · ${page.brand.name}`, done.start, done.end, done.location ?? done.link)} target="_blank" rel="noopener noreferrer" className="m-press flex h-12 items-center justify-center gap-2 rounded-2xl border border-border/70 bg-card text-[15px] font-semibold"><CalendarPlus className="w-5 h-5" /> Add to Google Calendar</a>
        <a href={done.manage} {...(embedded() ? { target: "_blank", rel: "noopener" } : {})} className="text-[13px] font-semibold text-muted-foreground">Need to change or cancel?</a>
      </div>
    </div>
  );
}

/** A customer's own booking, behind its private link */
export function ManageBooking({ token }: { token: string }) {
  const [d, setD] = useState<{ brand: Brand; booking: { title: string; start: string; end: string; location: string | null; link: string | null; status: string; name: string | null; past: boolean; movable: boolean } } | null>(null);
  const [missing, setMissing] = useState(false);
  const [sure, setSure] = useState(false);
  const [times, setTimes] = useState<Times | null>(null); // open while picking a new time
  const [slot, setSlot] = useState<string | null>(null);
  const [moved, setMoved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const load = useCallback(() => { void fetch(`/api/pub-book/x/${encodeURIComponent(token)}`, { cache: "no-store" }).then(async (r) => { if (r.ok) setD(await r.json()); else setMissing(true); }).catch(() => setMissing(true)); }, [token]);
  useEffect(load, [load]);
  async function findTimes(from?: string) {
    setBusy(true); setErr("");
    const r = await fetch(`/api/pub-book/x/${encodeURIComponent(token)}?days=14${from ? `&from=${from}` : ""}`, { cache: "no-store" }).catch(() => null);
    setBusy(false);
    const move = r?.ok ? ((await r.json()) as { move: Times | null }).move : null;
    if (move) { setTimes(move); setSlot(null); } else setErr("Couldn't load the free times. Please try again.");
  }
  async function move() {
    setBusy(true); setErr("");
    const r = await fetch(`/api/pub-book/x/${encodeURIComponent(token)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "reschedule", at: slot }) }).catch(() => null);
    setBusy(false);
    if (r?.ok) { setTimes(null); setSlot(null); setMoved(true); load(); return; }
    const error = (r && (await r.json().catch(() => ({}))).error) || "Couldn't move it. Please try again.";
    if (r?.status === 409) await findTimes(times?.from); // just taken: show what's still free
    setErr(error);
  }
  async function cancel() {
    setBusy(true); setErr("");
    const r = await fetch(`/api/pub-book/x/${encodeURIComponent(token)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cancel" }) }).catch(() => null);
    setBusy(false);
    if (r?.ok) load(); else setErr((r && (await r.json().catch(() => ({}))).error) || "Couldn't cancel. Please try again.");
  }
  if (missing) return <Shell><div className="phone-card p-8 text-center pop-in"><p className="font-semibold">We couldn&apos;t find this booking</p></div></Shell>;
  if (!d) return <Shell><div className="phone-card h-64 animate-pulse" /></Shell>;
  const b = d.booking, accent = d.brand.color || "#2563eb", off = b.status === "cancelled";
  return (
    <Shell brand={d.brand}>
      <div className="phone-card space-y-4 p-6 pop-in">
        <span className={`inline-block rounded-full px-2.5 py-1 text-[12px] font-semibold ${off ? "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300" : "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"}`}>{off ? "Cancelled" : b.past ? "Done" : moved ? "Moved" : "Booked"}</span>
        <div><p className="font-heading text-[22px] font-extrabold leading-tight">{b.title}</p><p className="mt-1 text-[15px]">{longWhen(b.start, b.end)} <span className="text-muted-foreground">(India time)</span></p></div>
        {b.location && <p className="inline-flex items-center gap-1.5 text-[14px] text-muted-foreground"><MapPin className="w-4 h-4" />{b.location}</p>}
        {b.link && !off && !b.past && <a href={b.link} target="_blank" rel="noopener noreferrer" className="m-press flex h-12 items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold text-white" style={{ backgroundColor: accent }}><Video className="w-5 h-5" /> Video call link</a>}
        {b.movable && !sure && !times && <button type="button" disabled={busy} onClick={() => void findTimes()} className="m-press flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-border/70 bg-card text-[15px] font-semibold disabled:opacity-60">{busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <CalendarClock className="w-5 h-5" />} Change time</button>}
        {!off && !b.past && !times && (sure ? (
          <div className="space-y-2 fade-in-fast">
            <p className="text-[15px]">Cancel this meeting? {d.brand.name} will be told.</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setSure(false)} className="m-press h-12 rounded-2xl border border-border/70 bg-card text-[15px] font-semibold">Keep it</button>
              <button type="button" disabled={busy} onClick={cancel} className="m-press h-12 rounded-2xl bg-red-600 text-[15px] font-semibold text-white disabled:opacity-60">{busy ? "Cancelling…" : "Cancel meeting"}</button>
            </div>
          </div>
        ) : <button type="button" onClick={() => setSure(true)} className="text-[14px] font-semibold text-red-600">Can&apos;t make it? Cancel</button>)}
        {slot && (
          <div className="space-y-3 fade-in-fast">
            <div className="rounded-2xl p-3.5 text-[15px]" style={{ backgroundColor: `color-mix(in oklab, ${accent} 10%, transparent)` }}><span className="block text-[13px] text-muted-foreground">New time</span><span className="font-semibold">{longWhen(slot, new Date(Date.parse(slot) + Date.parse(b.end) - Date.parse(b.start)).toISOString())}</span></div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setSlot(null)} className="m-press h-12 rounded-2xl border border-border/70 bg-card text-[15px] font-semibold">Back</button>
              <button type="button" disabled={busy} onClick={move} className="m-press h-12 rounded-2xl text-[15px] font-semibold text-white disabled:opacity-60" style={{ backgroundColor: accent }}>{busy ? "Moving…" : "Move meeting"}</button>
            </div>
          </div>
        )}
        {times && !slot && <button type="button" onClick={() => { setTimes(null); setErr(""); }} className="text-[14px] font-semibold" style={{ color: accent }}>Keep my current time</button>}
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      </div>
      {times && !slot && <PickTime times={times} accent={accent} loading={busy} onFrom={(f) => void findTimes(f)} onPick={(at) => { setErr(""); setSlot(at); }} />}
    </Shell>
  );
}

/** Shown inside a website by book.js */
const embedded = () => typeof window !== "undefined" && window.parent !== window && new URLSearchParams(window.location.search).has("embed");

function Shell({ brand, children }: { brand?: Brand; children: React.ReactNode }) {
  const [broken, setBroken] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // Inside a website: tell book.js how tall we are, so there's no scrollbar within the page
  useEffect(() => {
    if (!box.current || !embedded()) return;
    const el = box.current, o = new ResizeObserver(() => window.parent.postMessage({ dbsBooking: Math.ceil(el.getBoundingClientRect().height) }, "*"));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return (
    <main className="page min-h-dvh bg-background">
      <div ref={box} className="mx-auto w-full max-w-lg space-y-4 px-4 pb-12" style={{ paddingTop: "max(1.25rem, env(safe-area-inset-top))" }}>
        {brand && (
          <header className="flex items-center justify-center gap-2.5 py-2 fade-in-fast">
            {brand.logo && !broken
              ? <img src={brand.logo} alt={brand.name} onError={() => setBroken(true)} className="h-9 max-w-[180px] object-contain" /> // eslint-disable-line @next/next/no-img-element
              : <span className="text-[13px] font-semibold uppercase tracking-[.14em] text-muted-foreground">{brand.name}</span>}
          </header>
        )}
        {children}
        {brand && <p className="pt-4 text-center text-xs text-muted-foreground">{brand.name}</p>}
      </div>
    </main>
  );
}
