"use client";

/** One meeting: see it (join, answer the invite, call the customer) or plan / change it. */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Bell, Check, Clock, ExternalLink, Lock, Mail, MapPin, MessageCircle, Pencil, Phone, Repeat as RepeatIcon, Search, Trash2, UserRound, Video, X } from "lucide-react";
import { PhoneSheet } from "@/components/mobile/ui";
import { istInstant, istMinutes, isDate, type Repeat } from "@/lib/calendar-time";
import {
  BRAND, Field, Initials, REMIND_LABEL, REPEAT_LABEL, SWATCHES, Seg, Toggle, addDays, api, dayOf, fmtDay, ghost, input, primary, todayIst, useConfirm, waLink, whenLabel,
  type Attendee, type EventFull, type Meta,
} from "./shared";

export type NewDefaults = { date?: string; minutes?: number; title?: string; leadId?: string; contactId?: string; guestName?: string; guestEmail?: string; guestPhone?: string };
type Props = { meta: Meta; onClose: () => void; onDone: (text: string) => void; onError: (text: string) => void } & ({ id: string; occ: string | null; defaults?: undefined } | { id?: undefined; occ?: undefined; defaults: NewDefaults });

export function EventSheet(p: Props) {
  const [ev, setEv] = useState<EventFull | null>(null);
  const [editing, setEditing] = useState(!p.id);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!p.id) return;
    void api<{ event: EventFull }>(`/api/cal/events/${p.id}`).then((r) => { if (r.ok) setEv(r.data.event); else setGone(true); });
  }, [p.id]);
  const title = !p.id ? "New meeting" : editing ? "Change meeting" : ev?.title ?? "Meeting";
  return (
    <PhoneSheet title={title} onClose={p.onClose}>
      {gone ? <p className="pb-6 text-sm text-muted-foreground">This meeting was deleted, or it isn&apos;t yours to see.</p>
        : p.id && !ev ? <div className="mb-4 h-48 animate-pulse rounded-2xl bg-muted" />
        : editing ? <EventForm meta={p.meta} ev={ev} defaults={p.defaults ?? {}} onCancel={p.id ? () => setEditing(false) : p.onClose} onDone={p.onDone} onError={p.onError} />
        : <EventDetails meta={p.meta} ev={ev!} occ={p.occ ?? null} onEdit={() => setEditing(true)} onDone={p.onDone} onError={p.onError} />}
    </PhoneSheet>
  );
}

// ── details ──────────────────────────────────────────────────────────────────

const ANSWER: Record<Attendee["response"], { label: string; cls: string }> = {
  yes: { label: "Going", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" },
  maybe: { label: "Maybe", cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" },
  no: { label: "Not going", cls: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300" },
  pending: { label: "Not answered", cls: "bg-muted text-muted-foreground" },
};

function EventDetails({ meta, ev, occ, onEdit, onDone, onError }: { meta: Meta; ev: EventFull; occ: string | null; onEdit: () => void; onDone: (t: string) => void; onError: (t: string) => void }) {
  const { confirm, dialog } = useConfirm();
  const [busy, setBusy] = useState(false);
  const [opened] = useState(() => Date.now());
  const me = ev.attendees.find((a) => a.userId === meta.me.id);
  // A repeating meeting opened from one day shows that day's times
  const shown = useMemo(() => {
    if (!occ || ev.repeat === "none") return { start: ev.startAt, end: ev.endAt, allDay: ev.allDay };
    if (ev.allDay) { const len = (Date.parse(ev.endAt) - Date.parse(ev.startAt)) / 864e5; return { start: occ, end: addDays(occ, len), allDay: true }; }
    return { start: occ, end: new Date(Date.parse(occ) + Date.parse(ev.endAt) - Date.parse(ev.startAt)).toISOString(), allDay: false };
  }, [ev, occ]);
  const color = ev.color || BRAND;
  const guest = ev.guestName ?? ev.contactName;

  async function answer(response: "yes" | "no" | "maybe") {
    setBusy(true);
    const r = await api(`/api/cal/events/${ev.id}/rsvp`, { method: "POST", body: JSON.stringify({ response }) });
    setBusy(false);
    if (r.ok) onDone(response === "yes" ? "See you there" : response === "no" ? "Told them you can't make it" : "Saved as maybe");
    else onError(r.data.error ?? "Couldn't save");
  }
  async function mark(outcome: "attended" | "no_show") {
    setBusy(true);
    const r = await api(`/api/cal/events/${ev.id}`, { method: "PATCH", body: JSON.stringify({ outcome }) });
    setBusy(false);
    if (r.ok) onDone(outcome === "attended" ? "Marked as attended" : "Marked as a no-show"); else onError(r.data.error ?? "Couldn't save");
  }
  async function remove(one: boolean) {
    const customer = !!(ev.guestEmail || ev.bookingTypeId);
    if (!(await confirm({ title: one ? "Delete this one?" : ev.repeat !== "none" ? "Delete every time?" : "Delete this meeting?", body: one ? "Only this day's meeting goes; the rest stay." : customer && ev.guestEmail ? `Everyone on it is told, and ${guest ?? "the customer"} gets an email.` : "Everyone on it is told.", action: "Delete", danger: true }))) return;
    setBusy(true);
    const r = await api(`/api/cal/events/${ev.id}${one && occ ? `?occ=${encodeURIComponent(occ)}` : ""}`, { method: "DELETE" });
    setBusy(false);
    if (r.ok) onDone(one ? "That day's meeting is off" : "Meeting deleted"); else onError(r.data.error ?? "Couldn't delete");
  }

  return (
    <div className="space-y-4 pb-3">
      <div className="flex gap-3">
        <span className="mt-1 w-1.5 shrink-0 self-stretch rounded-full" style={{ backgroundColor: color }} />
        <div className="min-w-0 space-y-1">
          {ev.status === "cancelled" && <span className="inline-block rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:bg-red-500/15 dark:text-red-300">Cancelled</span>}
          <p className="flex items-center gap-1.5 text-[15px] font-semibold"><Clock className="w-4 h-4 text-muted-foreground" />{whenLabel(shown)}</p>
          {ev.repeat !== "none" && <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground"><RepeatIcon className="w-3.5 h-3.5" />{REPEAT_LABEL[ev.repeat]}{ev.repeatUntil ? `, until ${fmtDay(ev.repeatUntil, { day: "numeric", month: "short", year: "numeric" })}` : ""}</p>}
          {ev.private && <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground"><Lock className="w-3.5 h-3.5" />Private: teammates only see you&apos;re busy</p>}
          {ev.remindMins != null && <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground"><Bell className="w-3.5 h-3.5" />{REMIND_LABEL.find(([m]) => m === ev.remindMins)?.[1]}</p>}
        </div>
      </div>

      {ev.link && ev.status === "confirmed" && <a href={ev.link} target="_blank" rel="noopener noreferrer" className={`${primary} w-full`}><Video className="w-5 h-5" /> Join video call</a>}

      {(ev.location || guest) && (
        <div className="m-list">
          {ev.location && <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ev.location)}`} target="_blank" rel="noopener noreferrer" className="m-row"><MapPin className="w-5 h-5 text-indigo-600" /><span className="flex-1 py-2">{ev.location}</span><ExternalLink className="w-4 h-4 text-muted-foreground" /></a>}
          {guest && (
            <div className="m-row">
              <UserRound className="w-5 h-5 text-indigo-600" />
              <span className="min-w-0 flex-1 py-2">
                <span className="block truncate font-medium">{guest}</span>
                {(ev.guestEmail || ev.guestPhone) && <span className="block truncate text-xs text-muted-foreground">{[ev.guestPhone, ev.guestEmail].filter(Boolean).join(" · ")}</span>}
              </span>
              {ev.guestPhone && <a href={`tel:${ev.guestPhone}`} aria-label="Call" className="m-press grid size-9 place-items-center rounded-full bg-muted"><Phone className="w-4 h-4" /></a>}
              {ev.guestPhone && <a href={waLink(ev.guestPhone)} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp" className="m-press grid size-9 place-items-center rounded-full bg-muted"><MessageCircle className="w-4 h-4" /></a>}
              {ev.guestEmail && <a href={`mailto:${ev.guestEmail}`} aria-label="Email" className="m-press grid size-9 place-items-center rounded-full bg-muted"><Mail className="w-4 h-4" /></a>}
            </div>
          )}
          {ev.leadId && <Link href={`/crm/leads/${ev.leadId}`} className="m-row text-indigo-600 dark:text-indigo-400"><span className="flex-1 py-2 font-medium">Open the lead</span><ExternalLink className="w-4 h-4" /></Link>}
          {!ev.leadId && ev.contactId && <Link href={`/contacts/${ev.contactId}`} className="m-row text-indigo-600 dark:text-indigo-400"><span className="flex-1 py-2 font-medium">Open the contact</span><ExternalLink className="w-4 h-4" /></Link>}
        </div>
      )}

      <section>
        <p className="m-group-label">People</p>
        <ul className="m-list">
          <li className="m-row"><Initials name={ev.ownerName ?? "?"} /><span className="flex-1 py-2 font-medium">{ev.ownerId === meta.me.id ? "You" : ev.ownerName}</span><span className="text-xs text-muted-foreground">Organiser</span></li>
          {ev.attendees.map((a) => (
            <li key={a.userId} className="m-row"><Initials name={a.name} /><span className="flex-1 py-2 font-medium">{a.userId === meta.me.id ? "You" : a.name}</span><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${ANSWER[a.response].cls}`}>{ANSWER[a.response].label}</span></li>
          ))}
        </ul>
      </section>

      {ev.bookingTypeId && ev.editable && ev.status === "confirmed" && Date.parse(ev.startAt) <= opened && (
        <section>
          <p className="m-group-label">Did they come?</p>
          <div className={busy ? "pointer-events-none opacity-60" : ""}>
            <Seg label="Did they come?" value={ev.outcome ?? ("" as "attended")} onChange={mark} items={[{ id: "attended", label: "Attended" }, { id: "no_show", label: "No-show" }]} />
          </div>
        </section>
      )}

      {ev.guestAnswers.length > 0 && (
        <section>
          <p className="m-group-label">Their answers</p>
          <dl className="phone-card space-y-3 p-3.5">
            {ev.guestAnswers.map((x) => <div key={x.q}><dt className="text-xs font-semibold text-muted-foreground">{x.q}</dt><dd className="whitespace-pre-wrap text-[15px]">{x.a}</dd></div>)}
          </dl>
        </section>
      )}

      {(ev.description || ev.guestNotes) && (
        <section className="space-y-2">
          <p className="m-group-label">Notes</p>
          {ev.guestNotes && <p className="phone-card whitespace-pre-wrap p-3.5 text-[15px]"><span className="mb-1 block text-xs font-semibold text-muted-foreground">From {guest ?? "the customer"}</span>{ev.guestNotes}</p>}
          {ev.description && <p className="phone-card whitespace-pre-wrap p-3.5 text-[15px]">{ev.description}</p>}
        </section>
      )}

      {me && ev.status === "confirmed" && (
        <section>
          <p className="m-group-label">Are you going?</p>
          <div className={busy ? "pointer-events-none opacity-60" : ""}>
            <Seg label="Your answer" value={me.response === "pending" ? ("" as "yes") : me.response} onChange={answer} items={[{ id: "yes", label: "Yes" }, { id: "maybe", label: "Maybe" }, { id: "no", label: "No" }]} />
          </div>
        </section>
      )}

      {ev.editable && ev.status === "confirmed" && (
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button type="button" onClick={onEdit} className={ghost}><Pencil className="w-4 h-4" /> Change</button>
          {occ && ev.repeat !== "none" ? (
            <button type="button" disabled={busy} onClick={() => remove(true)} className={`${ghost} text-red-600`}><Trash2 className="w-4 h-4" /> This one</button>
          ) : <button type="button" disabled={busy} onClick={() => remove(false)} className={`${ghost} text-red-600`}><Trash2 className="w-4 h-4" /> Delete</button>}
          {occ && ev.repeat !== "none" && <button type="button" disabled={busy} onClick={() => remove(false)} className="col-span-2 text-[13px] font-semibold text-red-600">Delete every time</button>}
        </div>
      )}
      {dialog}
    </div>
  );
}

// ── plan or change ───────────────────────────────────────────────────────────

type Contact = { id: string; name: string; phone: string | null; email: string | null; company: string | null };
const hm = (mins: number) => `${String(Math.floor(mins / 60) % 24).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

function EventForm({ meta, ev, defaults, onCancel, onDone, onError }: { meta: Meta; ev: EventFull | null; defaults: NewDefaults; onCancel: () => void; onDone: (t: string) => void; onError: (t: string) => void }) {
  const today = todayIst();
  const [startMin] = useState(() => ev && !ev.allDay ? istMinutes(ev.startAt) : defaults.minutes ?? ((defaults.date ?? today) === today ? Math.min(23 * 60, Math.ceil((istMinutes(Date.now()) + 1) / 30) * 30) : 10 * 60));
  const [title, setTitle] = useState(ev?.title ?? defaults.title ?? "");
  const [allDay, setAllDay] = useState(ev?.allDay ?? false);
  const [date, setDate] = useState(ev ? dayOf(ev.startAt) : isDate(defaults.date) ? defaults.date : today);
  const [endDate, setEndDate] = useState(ev?.allDay ? ev.endAt : ev ? dayOf(ev.startAt) : isDate(defaults.date) ? defaults.date : today);
  const [start, setStart] = useState(hm(startMin));
  const [end, setEnd] = useState(hm(ev && !ev.allDay ? istMinutes(ev.endAt) : startMin + 30));
  const [repeat, setRepeat] = useState<Repeat>(ev?.repeat ?? "none");
  const [until, setUntil] = useState(ev?.repeatUntil ?? "");
  const [remind, setRemind] = useState<number | null>(ev ? ev.remindMins : 15);
  const [location, setLocation] = useState(ev?.location ?? "");
  const [link, setLink] = useState(ev?.link ?? "");
  const [people, setPeople] = useState<string[]>(ev?.attendees.map((a) => a.userId) ?? []);
  const [ownerId, setOwner] = useState(ev?.ownerId ?? meta.me.id);
  const [contact, setContact] = useState<{ id: string | null; name: string; email: string; phone: string }>({ id: ev?.contactId ?? defaults.contactId ?? null, name: ev?.guestName ?? ev?.contactName ?? defaults.guestName ?? "", email: ev?.guestEmail ?? defaults.guestEmail ?? "", phone: ev?.guestPhone ?? defaults.guestPhone ?? "" });
  const [leadId] = useState(ev?.leadId ?? defaults.leadId ?? null);
  const [sendInvite, setSendInvite] = useState(false);
  const [priv, setPriv] = useState(ev?.private ?? false);
  const [busyFlag, setBusyFlag] = useState(ev?.busy ?? true);
  const [color, setColor] = useState(ev?.color ?? BRAND);
  const [notes, setNotes] = useState(ev?.description ?? "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  // Starting from a lead or contact without its details: fetch them
  useEffect(() => {
    if (ev || !defaults.contactId || contact.name) return;
    void api<{ contact: Contact }>(`/api/contacts/${defaults.contactId}`).then((r) => r.ok && r.data.contact && setContact({ id: r.data.contact.id, name: r.data.contact.name, email: r.data.contact.email ?? "", phone: r.data.contact.phone ?? "" }));
  }, [ev, defaults.contactId, contact.name]);

  // Moving the start keeps the length
  const changeStart = (v: string) => { const len = toMin(end) - toMin(start); setStart(v); if (len > 0) setEnd(hm(Math.min(toMin(v) + len, 23 * 60 + 59))); };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (!title.trim()) { setErr("Give it a title"); return; }
    if (!allDay && toMin(end) <= toMin(start)) { setErr("It has to end after it starts"); return; }
    const body = {
      title, allDay, busy: busyFlag, private: priv, color, repeat, repeatUntil: repeat !== "none" && until ? until : null, remindMins: remind,
      startAt: allDay ? date : new Date(istInstant(date, start)).toISOString(), endAt: allDay ? (endDate < date ? date : endDate) : new Date(istInstant(date, end)).toISOString(),
      location, link, description: notes, attendees: people, ...(meta.role === "manager" ? { ownerId } : {}),
      contactId: contact.id, leadId, guestName: contact.name || null, guestEmail: contact.email || null, guestPhone: contact.phone || null, emailGuest: sendInvite,
    };
    setSaving(true);
    const r = await api(ev ? `/api/cal/events/${ev.id}` : "/api/cal/events", { method: ev ? "PATCH" : "POST", body: JSON.stringify(body) });
    setSaving(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't save"); onError(r.data.error ?? "Couldn't save"); return; }
    onDone(ev ? "Meeting changed" : people.length ? `Meeting set; ${people.length === 1 ? "they've" : "everyone's"} been invited` : "Meeting set");
  }

  const team = meta.people.filter((x) => x.id !== ownerId);
  return (
    <form onSubmit={save} className="space-y-4 pb-3">
      <input autoFocus={!ev} className={`${input} text-[17px] font-semibold`} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What's it for? e.g. Site visit" maxLength={200} aria-label="Title" />

      <div className="m-list"><Toggle on={allDay} onChange={setAllDay} label="All day" /></div>
      {allDay ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="From"><input type="date" className={input} value={date} onChange={(e) => { setDate(e.target.value); if (e.target.value > endDate) setEndDate(e.target.value); }} required /></Field>
          <Field label="To"><input type="date" className={input} value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} required /></Field>
        </div>
      ) : (
        <div className="grid grid-cols-[1.4fr_1fr_1fr] gap-2">
          <Field label="Day"><input type="date" className={`${input} px-3`} value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
          <Field label="Starts"><input type="time" step={300} className={`${input} px-3`} value={start} onChange={(e) => changeStart(e.target.value)} required /></Field>
          <Field label="Ends"><input type="time" step={300} className={`${input} px-3`} value={end} onChange={(e) => setEnd(e.target.value)} required /></Field>
        </div>
      )}
      {!allDay && <p className="-mt-2 px-1 text-xs text-muted-foreground">India time (IST){toMin(end) > toMin(start) ? ` · ${durationWords(toMin(end) - toMin(start))}` : ""}</p>}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Repeats">
          <select className={input} value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)}>{(Object.keys(REPEAT_LABEL) as Repeat[]).map((k) => <option key={k} value={k}>{REPEAT_LABEL[k]}</option>)}</select>
        </Field>
        <Field label="Reminder">
          <select className={input} value={remind ?? ""} onChange={(e) => setRemind(e.target.value === "" ? null : Number(e.target.value))}>{REMIND_LABEL.map(([m, l]) => <option key={l} value={m ?? ""}>{l}</option>)}</select>
        </Field>
      </div>
      {repeat !== "none" && <Field label="Until (optional)" hint="Leave empty to keep it going"><input type="date" className={input} value={until} min={date} onChange={(e) => setUntil(e.target.value)} /></Field>}

      <section className="space-y-2">
        <p className="m-group-label">Customer</p>
        <CustomerPicker value={contact} onChange={setContact} />
        {leadId && <p className="px-1 text-xs text-muted-foreground">Linked to the lead: it gets a note when this is set, moved or cancelled.</p>}
        {contact.email && meta.mail && <div className="m-list"><Toggle on={sendInvite} onChange={setSendInvite} label={ev ? "Email them the change" : "Email them the invite"} hint={`To ${contact.email}, with a calendar file`} /></div>}
      </section>

      <section className="space-y-2">
        <p className="m-group-label">Team</p>
        {meta.role === "manager" && meta.people.length > 1 && (
          <Field label="On whose calendar"><select className={input} value={ownerId} onChange={(e) => { setOwner(e.target.value); setPeople((l) => l.filter((x) => x !== e.target.value)); }}>{meta.people.map((x) => <option key={x.id} value={x.id}>{x.id === meta.me.id ? `${x.name} (you)` : x.name}</option>)}</select></Field>
        )}
        {team.length > 0 ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Invite teammates">
            {team.map((x) => {
              const on = people.includes(x.id);
              return (
                <button key={x.id} type="button" role="checkbox" aria-checked={on} onClick={() => setPeople((l) => (on ? l.filter((y) => y !== x.id) : [...l, x.id]))}
                  className={`m-press inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold ${on ? "bg-[#0b1b3a] text-white dark:bg-white dark:text-slate-900" : "border border-border/60 bg-card"}`}>
                  {on && <Check className="w-3.5 h-3.5" strokeWidth={3} />}{x.name}
                </button>
              );
            })}
          </div>
        ) : <p className="px-1 text-sm text-muted-foreground">Only you use Calendar for now.</p>}
      </section>

      <section className="space-y-3">
        <p className="m-group-label">Where</p>
        <input className={input} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Address, office or “Phone call”" maxLength={300} aria-label="Location" />
        <input className={input} value={link} onChange={(e) => setLink(e.target.value)} placeholder="Video call link (Google Meet, Zoom…)" inputMode="url" maxLength={500} aria-label="Video call link" />
      </section>

      <Field label="Notes"><textarea className={`${input} h-24 py-3`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} placeholder="Agenda, what to bring…" /></Field>

      <div className="m-list">
        <Toggle on={busyFlag} onChange={setBusyFlag} label="Show me as busy" hint="Booking pages won't offer this time" />
        <Toggle on={priv} onChange={setPriv} label="Private" hint="Teammates only see that you're busy" />
      </div>
      <div className="flex flex-wrap items-center gap-2.5 px-1" role="radiogroup" aria-label="Colour">
        {SWATCHES.map((c) => <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={`Colour ${c}`} onClick={() => setColor(c)} className={`m-press size-8 rounded-full ring-offset-2 ring-offset-background transition ${color === c ? "ring-2" : ""}`} style={{ backgroundColor: c, ["--tw-ring-color" as string]: c }} />)}
      </div>

      {err && <p role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:bg-red-500/15 dark:text-red-300">{err}</p>}
      <div className="grid grid-cols-[1fr_2fr] gap-2">
        <button type="button" onClick={onCancel} className={ghost}>Cancel</button>
        <button type="submit" disabled={saving} className={primary}>{saving ? "Saving…" : ev ? "Save changes" : "Save meeting"}</button>
      </div>
    </form>
  );
}
const durationWords = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} hour${m === 60 ? "" : "s"}`);

/** Pick a contact (or just type a name, email and phone) */
function CustomerPicker({ value, onChange }: { value: { id: string | null; name: string; email: string; phone: string }; onChange: (v: { id: string | null; name: string; email: string; phone: string }) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Contact[]>([]);
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => { void api<{ contacts: Contact[] }>(`/api/contacts?q=${encodeURIComponent(q.trim())}&limit=6`).then((r) => r.ok && setHits(r.data.contacts)); }, 200);
    return () => clearTimeout(t);
  }, [q]);
  if (value.name && !typing) return (
    <div className="m-list">
      <div className="m-row">
        <Initials name={value.name} />
        <span className="min-w-0 flex-1 py-2"><span className="block truncate font-medium">{value.name}</span><span className="block truncate text-xs text-muted-foreground">{[value.phone, value.email].filter(Boolean).join(" · ") || "No phone or email"}</span></span>
        <button type="button" onClick={() => setTyping(true)} aria-label="Edit customer details" className="m-press grid size-9 place-items-center rounded-full bg-muted"><Pencil className="w-4 h-4" /></button>
        <button type="button" onClick={() => onChange({ id: null, name: "", email: "", phone: "" })} aria-label="Remove customer" className="m-press grid size-9 place-items-center rounded-full bg-muted"><X className="w-4 h-4" /></button>
      </div>
    </div>
  );
  if (typing) return (
    <div className="space-y-2">
      <input className={input} value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} placeholder="Name" maxLength={120} aria-label="Customer name" />
      <div className="grid grid-cols-2 gap-2">
        <input className={input} value={value.phone} onChange={(e) => onChange({ ...value, phone: e.target.value })} placeholder="Phone" inputMode="tel" maxLength={30} aria-label="Customer phone" />
        <input className={input} value={value.email} onChange={(e) => onChange({ ...value, email: e.target.value })} placeholder="Email" inputMode="email" maxLength={200} aria-label="Customer email" />
      </div>
      <button type="button" onClick={() => setTyping(false)} className="px-1 text-[13px] font-semibold text-indigo-600">Done</button>
    </div>
  );
  return (
    <div className="space-y-2">
      <label className="flex h-11 items-center gap-2 rounded-2xl bg-muted px-3.5 text-muted-foreground">
        <Search className="w-4 h-4 shrink-0" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a contact, or leave empty" autoComplete="off" data-1p-ignore aria-label="Find a contact"
          className="bg-transparent min-w-0 flex-1 text-[15px] text-foreground outline-none placeholder:text-muted-foreground" />
      </label>
      {hits.length > 0 && (
        <ul className="m-list fade-in-fast">
          {hits.map((c) => (
            <li key={c.id}><button type="button" onClick={() => { onChange({ id: c.id, name: c.name, email: c.email ?? "", phone: c.phone ?? "" }); setQ(""); setHits([]); }} className="m-row w-full text-left">
              <Initials name={c.name} /><span className="min-w-0 flex-1 py-2"><span className="block truncate font-medium">{c.name}</span><span className="block truncate text-xs text-muted-foreground">{[c.company, c.phone, c.email].filter(Boolean).join(" · ")}</span></span>
            </button></li>
          ))}
        </ul>
      )}
      {q.trim().length >= 2 && <button type="button" onClick={() => { onChange({ id: null, name: q.trim(), email: "", phone: "" }); setTyping(true); setQ(""); }} className="px-1 text-[13px] font-semibold text-indigo-600">Someone new: “{q.trim()}”</button>}
    </div>
  );
}
