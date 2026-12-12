"use client";

/**
 * The calendar: month, week, day and list views of your meetings (or the team's), with dates from the other
 * apps on top. Tap an empty time to plan a meeting; tap a meeting to see it. On a phone: swipe to change
 * month/week/day, the + plans a meeting. On a computer: T = today, ← → = back and on, N = new.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Lock, MapPin, Plus, Repeat as RepeatIcon, Users, Video } from "lucide-react";
import { PhoneSheet } from "@/components/mobile/ui";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { usePhone } from "@/components/mobile/use-phone";
import { istMinutes } from "@/lib/calendar-time";
import {
  DOW, KIND, Notice, PERSON_COLORS, Page, Seg, Title, Toggle, addDays, addMonths, api, dayOf, fmtDay, fmtTime, monthLabel, small, startOfMonth,
  startOfWeek, todayIst, useCalMeta, Empty, BRAND, type Item, type Meta,
} from "./shared";
import { EventSheet, type NewDefaults } from "./event-sheet";

type View = "month" | "week" | "day" | "list";
type Scope = "me" | "team";
const HOUR = 48; // px per hour in the week and day grids

function range(view: View, a: string): [string, string] {
  if (view === "month") { const s = startOfWeek(startOfMonth(a)); return [s, addDays(s, 41)]; }
  if (view === "week") { const s = startOfWeek(a); return [s, addDays(s, 6)]; }
  if (view === "day") return [a, a];
  return [a, addDays(a, 29)];
}
function step(view: View, a: string, n: number) {
  return view === "month" ? addMonths(a, n) : view === "week" ? addDays(a, 7 * n) : view === "day" ? addDays(a, n) : addDays(a, 30 * n);
}
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

/** Does an item fall on an IST day? */
const covers = (i: Item, d: string) => dayOf(i.start) <= d && (i.allDay ? dayOf(i.end) : dayOf(new Date(Math.max(Date.parse(i.start), Date.parse(i.end) - 1)).toISOString())) >= d;
const sortItems = (a: Item, b: Item) => (a.allDay === b.allDay ? a.start.localeCompare(b.start) || a.title.localeCompare(b.title) : a.allDay ? -1 : 1);

export function CalendarHome() {
  const phone = usePhone();
  const router = useRouter();
  const params = useSearchParams();
  const { meta } = useCalMeta();
  const [view, setView] = useState<View | null>(null);
  const [anchor, setAnchor] = useState(todayIst());
  const [scope, setScope] = useState<Scope>("me");
  const [team, setTeam] = useState<string[]>([]);
  const [layers, setLayers] = useState<string[] | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [sheet, setSheet] = useState<{ id: string; occ: string | null } | { new: NewDefaults } | null>(null);
  const [pick, setPick] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Remembered choices (per device)
  useEffect(() => {
    const v = store.get("cal.view") as View | null;
    setView(v && ["month", "week", "day", "list"].includes(v) && !(phone && v === "week") ? v : phone ? "month" : "week");
    setScope(store.get("cal.scope") === "team" ? "team" : "me");
    try { setTeam(JSON.parse(store.get("cal.team") || "[]")); } catch { /* none */ }
  }, [phone]);
  useEffect(() => {
    if (!meta || layers) return;
    try { const l = JSON.parse(store.get("cal.layers") || "null"); setLayers(Array.isArray(l) ? l : meta.layers.map((x) => x.id)); } catch { setLayers(meta.layers.map((x) => x.id)); }
  }, [meta, layers]);
  const changeView = (v: View) => { setView(v); store.set("cal.view", v); };

  const people = useMemo(() => {
    if (!meta) return [];
    if (scope === "me") return [meta.me.id];
    const ids = team.filter((id) => meta.people.some((p) => p.id === id));
    return ids.length ? [meta.me.id, ...ids.filter((id) => id !== meta.me.id)] : meta.people.map((p) => p.id).slice(0, 12);
  }, [meta, scope, team]);
  const colorOf = useCallback((i: Item) => {
    if (i.kind !== "event") return i.kind === "busy" && scope === "team" ? PERSON_COLORS[Math.max(0, people.indexOf(i.people[0])) % PERSON_COLORS.length] : KIND[i.kind].color;
    if (scope === "team") return PERSON_COLORS[Math.max(0, people.indexOf(i.people[0])) % PERSON_COLORS.length];
    return i.color || BRAND;
  }, [scope, people]);

  const [from, to] = view ? range(view, anchor) : ["", ""];
  const load = useCallback(() => {
    if (!view || !meta || !layers) return;
    const q = new URLSearchParams({ from, to, people: people.join(","), layers: scope === "me" ? layers.join(",") : "" });
    void api<{ items: Item[] }>(`/api/cal/events?${q}`).then((r) => { if (r.ok) setItems(r.data.items.sort(sortItems)); else setMsg({ ok: false, text: r.data.error ?? "Couldn't load the calendar" }); });
  }, [view, meta, layers, from, to, people, scope]);
  useEffect(load, [load]);
  // Fresh when you come back to the tab
  useEffect(() => { const f = () => { if (document.visibilityState === "visible") load(); }; document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, [load]);

  const newAt = useCallback((d: NewDefaults = {}) => setSheet({ new: d }), []);
  usePhoneAction({ label: "New meeting", icon: Plus, onClick: () => newAt({ date: anchor }) });

  // Links in: ?event=<id> opens it; ?new=1 (from a lead, a contact or the + menu) starts one
  useEffect(() => {
    const ev = params.get("event"), nw = params.get("new");
    if (!ev && !nw) return;
    if (ev) setSheet({ id: ev, occ: null });
    else {
      const g = (k: string) => params.get(k) || undefined;
      newAt({ title: g("title"), leadId: g("leadId"), contactId: g("contactId"), guestName: g("guestName"), guestEmail: g("guestEmail"), guestPhone: g("guestPhone"), date: g("date") });
    }
    router.replace("/calendar", { scroll: false });
  }, [params, router, newAt]);

  // Keyboard on computers
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (sheet || pick || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement)?.closest?.("input,textarea,select,[contenteditable=true]")) return;
      if (e.key === "t" || e.key === "T") setAnchor(todayIst());
      else if (e.key === "ArrowLeft" && view) setAnchor((a) => step(view, a, -1));
      else if (e.key === "ArrowRight" && view) setAnchor((a) => step(view, a, 1));
      else if (e.key === "n" || e.key === "N") { e.preventDefault(); newAt({ date: anchor }); }
      else return;
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [sheet, pick, view, anchor, newAt]);

  // Swipe sideways on the calendar to move a month / week / day (the page's tab swipe steps aside: data-no-swipe)
  const [slide, setSlide] = useState<"" | "l" | "r">("");
  const go = (n: number) => { if (!view) return; setSlide(n > 0 ? "l" : "r"); setAnchor((a) => step(view, a, n)); };
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const swipe = {
    onTouchStart: (e: React.TouchEvent) => { const t = e.touches[0]; touch.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, t: Date.now() } : null; },
    onTouchEnd: (e: React.TouchEvent) => {
      const s = touch.current; touch.current = null;
      if (!s) return;
      const t = e.changedTouches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - s.t < 600) go(dx < 0 ? 1 : -1);
    },
  };

  const today = todayIst();
  const heading = !view ? "" : view === "month" ? monthLabel(anchor) : view === "week" ? weekLabel(from, to) : view === "day" ? fmtDay(anchor, { weekday: "long", day: "numeric", month: "long" }) : `From ${fmtDay(anchor, { day: "numeric", month: "long" })}`;
  const views: { id: View; label: string }[] = phone ? [{ id: "month", label: "Month" }, { id: "day", label: "Day" }, { id: "list", label: "List" }] : [{ id: "month", label: "Month" }, { id: "week", label: "Week" }, { id: "day", label: "Day" }, { id: "list", label: "List" }];
  const open = (i: Item) => {
    if (i.kind === "event" && i.eventId) setSheet({ id: i.eventId, occ: i.repeat && i.repeat !== "none" ? i.occ : null });
    else if (i.href) router.push(i.href);
    else if (i.kind === "busy") setMsg({ ok: true, text: `${meta?.people.find((p) => p.id === i.people[0])?.name ?? "They"} ${i.allDay ? "is busy that day" : `is busy ${fmtTime(i.start)} – ${fmtTime(i.end)}`}` });
  };
  const teamCount = scope === "team" ? people.length : 0;

  return (
    <Page wide>
      <Title eyebrow={<span className="tabular-nums">{heading}</span>} title="Calendar"
        actions={<>
          <button type="button" onClick={() => setPick(true)} className={`${small} border border-border/70 bg-card`} aria-label="Choose calendars">
            <Users className="w-4 h-4" /><span className="max-sm:hidden">{scope === "team" ? `Team · ${teamCount}` : "Mine"}</span>
          </button>
          <button type="button" data-phone-action onClick={() => newAt({ date: anchor })} className={`${small} bg-indigo-600 text-white`}><Plus className="w-4 h-4" /> New meeting</button>
        </>} />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => go(-1)} aria-label="Back" className="m-press grid size-10 place-items-center rounded-xl border border-border/70 bg-card"><ChevronLeft className="w-4 h-4" /></button>
          <button type="button" onClick={() => { setSlide(""); setAnchor(today); }} disabled={view === "day" ? anchor === today : from <= today && today <= to}
            className={`${small} border border-border/70 bg-card disabled:opacity-50`}>Today</button>
          <button type="button" onClick={() => go(1)} aria-label="On" className="m-press grid size-10 place-items-center rounded-xl border border-border/70 bg-card"><ChevronRight className="w-4 h-4" /></button>
        </div>
        <div className="ml-auto w-full sm:w-auto sm:min-w-[300px]">{view && <Seg label="View" value={view} onChange={changeView} items={views} />}</div>
      </div>

      {scope === "team" && meta && (
        <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 text-[13px] text-muted-foreground" aria-label="Whose calendars">
          {people.map((id, n) => <span key={id} className="inline-flex shrink-0 items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ backgroundColor: PERSON_COLORS[n % PERSON_COLORS.length] }} />{id === meta.me.id ? "You" : meta.people.find((p) => p.id === id)?.name}</span>)}
        </div>
      )}

      <div data-no-swipe {...swipe} key={`${view}:${from}`} className={slide === "l" ? "cal-in-left" : slide === "r" ? "cal-in-right" : "fade-in-fast"}>
        {!view || !items || !meta ? <div className="phone-card h-[420px] animate-pulse" /> :
          view === "month" ? <MonthView from={from} anchor={anchor} items={items} colorOf={colorOf} phone={phone} onPick={(d) => setAnchor(d)} onDay={(d) => { setAnchor(d); changeView("day"); }} onNew={(d) => newAt({ date: d })} onOpen={open} /> :
          view === "list" ? <ListView from={from} to={to} items={items} colorOf={colorOf} onOpen={open} onNew={() => newAt({ date: anchor })} /> :
          <TimeGrid days={view === "week" ? Array.from({ length: 7 }, (_, i) => addDays(from, i)) : [anchor]} items={items} colorOf={colorOf} onOpen={open} onNew={(d, m) => newAt({ date: d, minutes: m })} onDay={(d) => { setAnchor(d); changeView("day"); }} />}
      </div>

      {pick && meta && layers && (
        <Pick meta={meta} scope={scope} team={team} layers={layers} onClose={() => setPick(false)}
          onChange={(s, t, l) => { setScope(s); setTeam(t); setLayers(l); store.set("cal.scope", s); store.set("cal.team", JSON.stringify(t)); store.set("cal.layers", JSON.stringify(l)); }} />
      )}
      {sheet && meta && (
        <EventSheet meta={meta} {...("id" in sheet ? { id: sheet.id, occ: sheet.occ } : { defaults: sheet.new })} onClose={() => setSheet(null)}
          onDone={(text) => { setSheet(null); setMsg({ ok: true, text }); load(); }} onError={(text) => setMsg({ ok: false, text })} />
      )}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function weekLabel(a: string, b: string) {
  return a.slice(0, 7) === b.slice(0, 7) ? `${fmtDay(a, { day: "numeric" })} – ${fmtDay(b, { day: "numeric", month: "long", year: "numeric" })}` : `${fmtDay(a, { day: "numeric", month: "short" })} – ${fmtDay(b, { day: "numeric", month: "short", year: "numeric" })}`;
}

// ── a coloured chip for an item ──────────────────────────────────────────────

function Chip({ i, color, compact, onOpen }: { i: Item; color: string; compact?: boolean; onOpen: (i: Item) => void }) {
  const pending = i.response === "pending";
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(i); }} title={i.title}
      className={`m-press flex w-full min-w-0 items-center gap-1 truncate rounded-md px-1.5 text-left font-medium ${compact ? "h-5 text-[11px]" : "h-6 text-xs"} ${pending ? "border border-dashed" : ""} ${i.response === "no" ? "line-through opacity-60" : ""}`}
      style={{ background: `color-mix(in oklab, ${color} ${i.allDay ? 22 : 13}%, transparent)`, borderColor: color, color: `color-mix(in oklab, ${color} 70%, var(--foreground))` }}>
      {!i.allDay && <span className="shrink-0 tabular-nums opacity-80">{fmtTime(i.start)}</span>}
      <span className="truncate">{i.title}</span>
    </button>
  );
}

// ── month ────────────────────────────────────────────────────────────────────

function MonthView({ from, anchor, items, colorOf, phone, onPick, onDay, onNew, onOpen }: {
  from: string; anchor: string; items: Item[]; colorOf: (i: Item) => string; phone: boolean;
  onPick: (d: string) => void; onDay: (d: string) => void; onNew: (d: string) => void; onOpen: (i: Item) => void;
}) {
  const today = todayIst(), month = anchor.slice(0, 7);
  const days = Array.from({ length: 42 }, (_, i) => addDays(from, i));
  const by = useMemo(() => { const m = new Map<string, Item[]>(); for (const d of days) m.set(d, items.filter((i) => covers(i, d))); return m; }, [items, from]); // eslint-disable-line react-hooks/exhaustive-deps
  const head = <div className="grid grid-cols-7 border-b border-border/60 text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{[1, 2, 3, 4, 5, 6, 0].map((d) => <div key={d} className="py-2">{DOW[d].slice(0, phone ? 1 : 3)}</div>)}</div>;
  if (phone) {
    const sel = by.get(anchor) ?? [];
    return (
      <div className="space-y-4">
        <div className="phone-card overflow-hidden">
          {head}
          <div className="grid grid-cols-7">
            {days.filter((d, n) => n < 35 || days[n - (n % 7)].slice(0, 7) === month).map((d) => {
              const its = by.get(d) ?? [], on = d === anchor, out = d.slice(0, 7) !== month;
              return (
                <button key={d} type="button" onClick={() => onPick(d)} aria-label={fmtDay(d, { weekday: "long", day: "numeric", month: "long" })} aria-pressed={on}
                  className={`flex h-12 flex-col items-center gap-0.5 pt-1 ${out ? "text-muted-foreground/50" : ""}`}>
                  <span className={`grid size-8 place-items-center rounded-full text-[15px] tabular-nums transition-colors ${on ? "bg-[#0b1b3a] font-bold text-white dark:bg-white dark:text-slate-900" : d === today ? "font-bold text-indigo-600" : ""}`}>{Number(d.slice(8))}</span>
                  <span className="flex h-1.5 gap-0.5">{its.slice(0, 3).map((i) => <span key={i.id} className="size-1.5 rounded-full" style={{ backgroundColor: colorOf(i) }} />)}</span>
                </button>
              );
            })}
          </div>
        </div>
        <section className="space-y-2">
          <p className="m-group-label">{anchor === today ? "Today" : fmtDay(anchor, { weekday: "long", day: "numeric", month: "long" })}</p>
          {sel.length ? <ItemRows items={sel} colorOf={colorOf} onOpen={onOpen} /> : (
            <button type="button" onClick={() => onNew(anchor)} className="phone-card flex w-full items-center gap-3 p-4 text-left text-[15px] text-muted-foreground">
              <CalendarPlus className="w-5 h-5 text-indigo-600" /> Nothing planned. Tap to add a meeting.
            </button>
          )}
        </section>
      </div>
    );
  }
  return (
    <div className="phone-card overflow-hidden">
      {head}
      <div className="grid grid-cols-7 grid-rows-6">
        {days.map((d, n) => {
          const its = by.get(d) ?? [], out = d.slice(0, 7) !== month;
          return (
            <div key={d} role="button" tabIndex={0} onClick={() => onNew(d)} onKeyDown={(e) => { if (e.key === "Enter") onNew(d); }} aria-label={`Add a meeting on ${fmtDay(d)}`}
              className={`group min-h-[112px] cursor-pointer space-y-1 p-1.5 transition-colors hover:bg-muted/50 ${n % 7 ? "border-l border-border/50" : ""} ${n >= 7 ? "border-t border-border/50" : ""} ${out ? "bg-muted/30" : ""}`}>
              <div className="flex items-center justify-between">
                <button type="button" onClick={(e) => { e.stopPropagation(); onDay(d); }} className={`grid size-7 place-items-center rounded-full text-[13px] tabular-nums hover:bg-muted ${d === today ? "bg-indigo-600 font-bold text-white hover:bg-indigo-600" : out ? "text-muted-foreground/60" : "font-semibold"}`}>{Number(d.slice(8))}</button>
                <Plus className="w-3.5 h-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
              </div>
              {its.slice(0, 3).map((i) => <Chip key={i.id} i={i} color={colorOf(i)} compact onOpen={onOpen} />)}
              {its.length > 3 && <button type="button" onClick={(e) => { e.stopPropagation(); onDay(d); }} className="px-1.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground">+{its.length - 3} more</button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── list ─────────────────────────────────────────────────────────────────────

function ItemRows({ items, colorOf, onOpen }: { items: Item[]; colorOf: (i: Item) => string; onOpen: (i: Item) => void }) {
  return (
    <ul className="phone-card divide-y divide-border/60 overflow-hidden">
      {items.map((i) => {
        const c = colorOf(i);
        const sub = i.kind === "event" ? [i.guest, i.location].filter(Boolean).join(" · ") : i.kind === "busy" ? "" : [KIND[i.kind].label, i.sub].filter(Boolean).join(" · ");
        return (
          <li key={i.id}>
            <button type="button" onClick={() => onOpen(i)} className="flex w-full items-stretch gap-3 px-3.5 py-3 text-left">
              <span className="w-14 shrink-0 pt-0.5 text-[13px] tabular-nums text-muted-foreground">{i.allDay ? "All day" : <>{fmtTime(i.start)}<span className="block text-[11px] opacity-70">{fmtTime(i.end)}</span></>}</span>
              <span className="w-1 shrink-0 rounded-full" style={{ backgroundColor: c }} />
              <span className="min-w-0 flex-1">
                <span className={`flex items-center gap-1.5 text-[15px] font-semibold ${i.response === "no" ? "line-through opacity-60" : ""}`}>
                  <span className="truncate">{i.title}</span>
                  {i.repeat && i.repeat !== "none" && <RepeatIcon className="w-3.5 h-3.5 shrink-0 text-muted-foreground" aria-label="Repeats" />}
                  {i.link && <Video className="w-3.5 h-3.5 shrink-0 text-muted-foreground" aria-label="Video call" />}
                  {i.response === "pending" && <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">Invite</span>}
                </span>
                {sub && <span className="flex items-center gap-1 truncate text-[13px] text-muted-foreground">{i.location && i.kind === "event" && <MapPin className="w-3 h-3 shrink-0" />}{sub}</span>}
              </span>
              {i.kind === "busy" && <Lock className="w-4 h-4 shrink-0 self-center text-muted-foreground" />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ListView({ from, to, items, colorOf, onOpen, onNew }: { from: string; to: string; items: Item[]; colorOf: (i: Item) => string; onOpen: (i: Item) => void; onNew: () => void }) {
  const today = todayIst();
  const groups: { d: string; its: Item[] }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) { const its = items.filter((i) => covers(i, d)); if (its.length) groups.push({ d, its }); }
  if (!groups.length) return <Empty icon={CalendarDays} title="Nothing planned" text="Meetings, follow-ups and deadlines for the next 30 days show up here."><button type="button" onClick={onNew} className={`${small} bg-indigo-600 text-white`}><Plus className="w-4 h-4" /> New meeting</button></Empty>;
  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <section key={g.d} className="space-y-2">
          <p className="m-group-label">{g.d === today ? `Today · ${fmtDay(g.d)}` : g.d === addDays(today, 1) ? `Tomorrow · ${fmtDay(g.d)}` : fmtDay(g.d, { weekday: "long", day: "numeric", month: "long" })}</p>
          <ItemRows items={g.its} colorOf={colorOf} onOpen={onOpen} />
        </section>
      ))}
    </div>
  );
}

// ── week and day: a time grid ────────────────────────────────────────────────

type Placed = { i: Item; top: number; height: number; col: number; cols: number };
/** Side-by-side columns for meetings that overlap, like a paper diary */
function place(its: Item[], day: string): Placed[] {
  const seg = its.map((i) => {
    const s = dayOf(i.start) < day ? 0 : istMinutes(i.start);
    const endDay = dayOf(new Date(Math.max(Date.parse(i.start), Date.parse(i.end) - 1)).toISOString());
    const e = endDay > day ? 1440 : Math.max(s + 15, istMinutes(i.end) || 1440);
    return { i, s, e };
  }).sort((a, b) => a.s - b.s || b.e - a.e);
  const out: Placed[] = [];
  let cluster: (typeof seg[number] & { col: number })[] = [], end = -1;
  const flush = () => { const cols = Math.max(1, ...cluster.map((c) => c.col + 1)); for (const c of cluster) out.push({ i: c.i, top: (c.s / 60) * HOUR, height: Math.max(18, ((c.e - c.s) / 60) * HOUR - 2), col: c.col, cols }); cluster = []; };
  for (const x of seg) {
    if (x.s >= end) { flush(); end = -1; }
    const used = new Set(cluster.filter((c) => c.e > x.s).map((c) => c.col));
    let col = 0; while (used.has(col)) col++;
    cluster.push({ ...x, col }); end = Math.max(end, x.e);
  }
  flush();
  return out;
}

function TimeGrid({ days, items, colorOf, onOpen, onNew, onDay }: { days: string[]; items: Item[]; colorOf: (i: Item) => string; onOpen: (i: Item) => void; onNew: (d: string, minutes: number) => void; onDay: (d: string) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const today = todayIst();
  const [nowMin, setNowMin] = useState(() => istMinutes(Date.now()));
  useEffect(() => { const t = setInterval(() => setNowMin(istMinutes(Date.now())), 60_000); return () => clearInterval(t); }, []);
  // Open at the working day (or just before now), not at midnight
  useEffect(() => { const el = scroller.current; if (el) el.scrollTop = Math.max(0, ((days.includes(today) ? Math.min(nowMin, 17 * 60) : 8 * 60) / 60 - 1) * HOUR); }, [days.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const allDay = days.map((d) => items.filter((i) => i.allDay && covers(i, d)));
  const timed = days.map((d) => place(items.filter((i) => !i.allDay && covers(i, d)), d));
  const cols = { gridTemplateColumns: `52px repeat(${days.length}, minmax(0, 1fr))` };
  const multi = days.length > 1;
  const cell = (children: ReactNode, d: string, k: number) => <div key={d} className={`min-w-0 space-y-0.5 p-1 ${k ? "border-l border-border/50" : ""}`}>{children}</div>;
  return (
    <div className="phone-card overflow-hidden">
      {multi && (
        <div className="grid border-b border-border/60" style={cols}>
          <div />
          {days.map((d, k) => (
            <button key={d} type="button" onClick={() => onDay(d)} className={`flex flex-col items-center py-2 ${k ? "border-l border-border/50" : ""}`}>
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{DOW[new Date(d + "T00:00:00Z").getUTCDay()]}</span>
              <span className={`mt-0.5 grid size-8 place-items-center rounded-full text-[15px] font-bold tabular-nums ${d === today ? "bg-indigo-600 text-white" : ""}`}>{Number(d.slice(8))}</span>
            </button>
          ))}
        </div>
      )}
      {allDay.some((a) => a.length) && (
        <div className="grid border-b border-border/60" style={cols}>
          <div className="px-1.5 pt-1.5 text-right text-[10px] font-semibold uppercase text-muted-foreground">All day</div>
          {allDay.map((its, k) => cell(its.map((i) => <Chip key={i.id} i={i} color={colorOf(i)} compact onOpen={onOpen} />), days[k], k))}
        </div>
      )}
      <div ref={scroller} className="relative max-h-[calc(100dvh-280px)] min-h-[360px] overflow-y-auto overscroll-contain">
        <div className="relative grid" style={{ ...cols, height: 24 * HOUR }}>
          <div className="relative">
            {Array.from({ length: 23 }, (_, h) => <span key={h} className="absolute right-1.5 -translate-y-1/2 text-[10px] tabular-nums text-muted-foreground" style={{ top: (h + 1) * HOUR }}>{fmtHour(h + 1)}</span>)}
          </div>
          {days.map((d, k) => (
            <div key={d} className={`relative ${k ? "border-l border-border/50" : ""} ${d === today && multi ? "bg-indigo-500/[.03]" : ""}`}
              onClick={(e) => { const y = e.clientY - e.currentTarget.getBoundingClientRect().top; onNew(d, Math.min(23 * 60 + 30, Math.floor(y / HOUR * 2) * 30)); }}>
              {Array.from({ length: 24 }, (_, h) => <div key={h} className="pointer-events-none absolute inset-x-0 border-t border-border/40" style={{ top: h * HOUR }} />)}
              {timed[k].map((p) => {
                const c = colorOf(p.i), short = p.height < 34;
                return (
                  <button key={p.i.id} type="button" onClick={(e) => { e.stopPropagation(); onOpen(p.i); }} title={`${p.i.title} · ${fmtTime(p.i.start)} – ${fmtTime(p.i.end)}`}
                    className={`pop-in absolute overflow-hidden rounded-lg border-l-[3px] px-1.5 text-left text-xs leading-tight shadow-sm transition-[filter] hover:brightness-95 ${p.i.response === "pending" ? "border border-dashed" : ""} ${p.i.response === "no" ? "opacity-50" : ""}`}
                    style={{ top: p.top + 1, height: p.height, left: `calc(${(p.col / p.cols) * 100}% + 2px)`, width: `calc(${100 / p.cols}% - 4px)`, borderColor: c, background: `color-mix(in oklab, ${c} 16%, var(--card))`, color: `color-mix(in oklab, ${c} 65%, var(--foreground))` }}>
                    <span className={`block truncate font-semibold ${short ? "" : "pt-0.5"}`}>{short ? `${fmtTime(p.i.start)} ${p.i.title}` : p.i.title}</span>
                    {!short && <span className="block truncate opacity-80">{fmtTime(p.i.start)} – {fmtTime(p.i.end)}{p.i.location ? ` · ${p.i.location}` : ""}</span>}
                  </button>
                );
              })}
              {d === today && <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: (nowMin / 60) * HOUR }}><span className="-ml-1 size-2.5 rounded-full bg-red-500" /><span className="h-0.5 flex-1 bg-red-500" /></div>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
const fmtHour = (h: number) => (h === 12 ? "12 pm" : h > 12 ? `${h - 12} pm` : `${h} am`);

// ── whose calendars, and what else to show ──────────────────────────────────

function Pick({ meta, scope, team, layers, onChange, onClose }: { meta: Meta; scope: Scope; team: string[]; layers: string[]; onChange: (s: Scope, t: string[], l: string[]) => void; onClose: () => void }) {
  const others = meta.people.filter((p) => p.id !== meta.me.id);
  const chosen = team.length ? team : others.map((p) => p.id).slice(0, 11);
  return (
    <PhoneSheet title="Calendars" onClose={onClose}>
      <div className="space-y-5 pb-3">
        <Seg label="Whose" value={scope} onChange={(s) => onChange(s, team, layers)} items={[{ id: "me", label: "My calendar" }, { id: "team", label: "Team" }]} />
        {scope === "team" ? (
          <section>
            <p className="m-group-label">Show with yours</p>
            {others.length ? (
              <div className="m-list">
                {others.map((p) => {
                  const on = chosen.includes(p.id);
                  return <Toggle key={p.id} on={on} label={p.name} onChange={(v) => onChange("team", v ? [...chosen, p.id] : chosen.filter((x) => x !== p.id), layers)} />;
                })}
              </div>
            ) : <p className="px-1 text-sm text-muted-foreground">No one else uses Calendar yet. Give teammates the app in Team.</p>}
            <p className="mt-2 px-1 text-xs text-muted-foreground">{meta.role === "manager" ? "You see the team's meetings in full, except ones marked private." : "You see when teammates are busy; the details stay theirs."}</p>
          </section>
        ) : meta.layers.length > 0 && (
          <section>
            <p className="m-group-label">Also show</p>
            <div className="m-list">
              {meta.layers.map((l) => <Toggle key={l.id} on={layers.includes(l.id)} label={l.label} onChange={(v) => onChange("me", team, v ? [...layers, l.id] : layers.filter((x) => x !== l.id))} />)}
            </div>
          </section>
        )}
        <button type="button" onClick={onClose} className="m-press h-12 w-full rounded-2xl bg-indigo-600 text-[15px] font-semibold text-white">Done</button>
      </div>
    </PhoneSheet>
  );
}
