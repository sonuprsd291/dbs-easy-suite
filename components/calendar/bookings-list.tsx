"use client";

/** Who booked: coming up, past (attended or no-show) and cancelled. */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CalendarCheck, MessageCircle } from "lucide-react";
import { EventSheet } from "./event-sheet";
import { Empty, Notice, Page, Seg, Title, api, dayOf, fmtDay, fmtTime, small, todayIst, useCalMeta, waLink } from "./shared";

type When = "upcoming" | "past" | "cancelled";
type Row = {
  id: string; start: string; end: string; name: string; phone: string | null; page: string; color: string | null; host: string | null; mine: boolean;
  outcome: "attended" | "no_show" | null; editable: boolean; started: boolean; rebook: string | null;
};
type Data = { when: When; items: Row[]; more: boolean; last30: { attended: number; noShow: number; unmarked: number } };
const NONE: Record<When, [string, string]> = {
  upcoming: ["No bookings coming up", "Share a booking page on WhatsApp, Instagram or your website and they'll show here."],
  past: ["No past bookings yet", "After a meeting, mark here whether the customer came."],
  cancelled: ["Nothing cancelled", "Bookings that you or a customer cancel are kept here."],
};

export function BookingsList() {
  const { meta } = useCalMeta();
  const [when, setWhen] = useState<When>("upcoming");
  const [data, setData] = useState<Data | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    void api<Omit<Data, "when">>(`/api/cal/bookings?when=${when}`).then((r) => { if (r.ok) setData({ ...r.data, when }); else setMsg({ ok: false, text: "Couldn't load the bookings" }); });
  }, [when]);
  useEffect(load, [load]);
  const closeMsg = useCallback(() => setMsg(null), []);

  async function mark(b: Row, outcome: "attended" | "no_show") {
    const next = b.outcome === outcome ? null : outcome; // tap again to undo
    const r = await api(`/api/cal/events/${b.id}`, { method: "PATCH", body: JSON.stringify({ outcome: next }) });
    if (!r.ok) setMsg({ ok: false, text: r.data.error ?? "Couldn't save" });
    load();
  }

  const shown = data?.when === when ? data : null;
  const days: [string, Row[]][] = [];
  for (const b of shown?.items ?? []) { const d = dayOf(b.start); if (days.at(-1)?.[0] === d) days.at(-1)![1].push(b); else days.push([d, [b]]); }
  const l = shown?.last30, marked = l ? l.attended + l.noShow : 0;

  return (
    <Page>
      <Title title="Bookings" eyebrow="Meetings customers booked themselves" />
      <Seg label="Which bookings" value={when} onChange={setWhen} items={[{ id: "upcoming", label: "Coming up" }, { id: "past", label: "Past" }, { id: "cancelled", label: "Cancelled" }]} />
      {l && when === "past" && marked > 0 && (
        <p className="px-1 text-[14px] text-muted-foreground"><b className="text-foreground">{l.attended} of {marked}</b> came in the last 30 days{l.unmarked ? ` · ${l.unmarked} not marked` : ""}</p>
      )}
      {!shown || !meta ? <div className="phone-card h-40 animate-pulse" /> : !shown.items.length ? (
        <Empty icon={CalendarCheck} title={NONE[when][0]} text={NONE[when][1]}>
          {when === "upcoming" && <Link href="/calendar/booking" className={`${small} bg-indigo-600 text-white`}>Booking pages</Link>}
        </Empty>
      ) : days.map(([d, rows]) => (
        <section key={d}>
          <p className="m-group-label">{d === todayIst() ? "Today" : fmtDay(d, { weekday: "long", day: "numeric", month: "long" })}</p>
          <ul className="m-list">
            {rows.map((b) => (
              <li key={b.id} className="m-row flex-wrap">
                <button type="button" onClick={() => setOpen(b.id)} className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left">
                  <span className="h-9 w-1 shrink-0 rounded-full" style={{ backgroundColor: b.color ?? "#2563eb" }} />
                  <span className="min-w-0"><span className="block truncate font-semibold">{b.name}</span><span className="block truncate text-[13px] text-muted-foreground">{fmtTime(b.start)} · {b.page}{b.mine ? "" : ` · ${b.host ?? ""}`}</span></span>
                </button>
                {when !== "cancelled" && b.started && b.editable ? (
                  <span className="flex shrink-0 gap-1.5 py-2" role="group" aria-label={`Did ${b.name} come?`}>
                    {([["attended", "Attended", "bg-emerald-600"], ["no_show", "No-show", "bg-red-600"]] as const).map(([id, label, on]) => (
                      <button key={id} type="button" aria-pressed={b.outcome === id} onClick={() => mark(b, id)} className={`m-press h-9 rounded-full px-3 text-[13px] font-semibold ${b.outcome === id ? `${on} text-white` : "bg-muted text-muted-foreground"}`}>{label}</button>
                    ))}
                  </span>
                ) : b.phone && when === "upcoming" && <a href={waLink(b.phone)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${b.name}`} className="m-press grid size-9 shrink-0 place-items-center rounded-full bg-muted"><MessageCircle className="w-4 h-4" /></a>}
                {b.phone && b.rebook && (b.outcome === "no_show" || when === "cancelled") && (
                  <a href={waLink(b.phone, `Hi ${b.name.split(" ")[0]}, sorry we missed you for the ${b.page.toLowerCase()}. Pick a new time here: ${window.location.origin}${b.rebook}`)} target="_blank" rel="noopener noreferrer" className="flex w-full items-center gap-1.5 pb-2.5 pl-4 text-[13px] font-semibold text-emerald-700 dark:text-emerald-400"><MessageCircle className="w-3.5 h-3.5" /> Invite to rebook on WhatsApp</a>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {shown?.more && <p className="px-1 text-center text-[13px] text-muted-foreground">Showing the first 100</p>}
      {open && meta && <EventSheet meta={meta} id={open} occ={null} onClose={() => setOpen(null)} onDone={(text) => { setOpen(null); setMsg({ ok: true, text }); load(); }} onError={(text) => setMsg({ ok: false, text })} />}
      <Notice msg={msg} onClose={closeMsg} />
    </Page>
  );
}
