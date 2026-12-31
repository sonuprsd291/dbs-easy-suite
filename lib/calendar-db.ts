/**
 * DBS Easy Calendar: events (meetings, appointments, blocks of time), who's invited, working hours and
 * booking pages customers use to pick a time.
 *
 * Own tables, created on first use. An event links to Core records (contactId) and, by id only, to a CRM lead
 * (leadId); it never copies their details. Times follow lib/calendar-time.ts: timed events in UTC instants,
 * all-day events in dates; startDay/endDay (IST) are kept for range queries.
 */
import crypto from "node:crypto";
import { createId } from "@paralleldrive/cuid2";
import db, { getDb } from "@/lib/db";
import { DEFAULT_HOURS, cleanHours, occurrences, span, type Hours, type Occurrence, type Repeat } from "@/lib/calendar-time";

export type Outcome = "attended" | "no_show";
export type Answer = { q: string; a: string };
/** A question a booking page asks on top of name, email and phone */
export type Question = { id: string; label: string; kind: "text" | "long" | "choice"; options: string[]; required: boolean };
export type Response = "pending" | "yes" | "no" | "maybe";
export type Attendee = { userId: string; name: string; response: Response };
export type CalEvent = {
  id: string; title: string; description: string | null; location: string | null; link: string | null;
  startAt: string; endAt: string; allDay: boolean; busy: boolean; color: string | null; private: boolean;
  repeat: Repeat; repeatUntil: string | null; exdates: string[]; remindMins: number | null;
  /** Email the customer this long before a booking (set when it's booked; null = don't) */
  guestRemindMins: number | null;
  /** What the customer answered to the booking page's own questions */
  guestAnswers: Answer[];
  /** After the meeting: did the customer come? */
  outcome: Outcome | null;
  ownerId: string; ownerName: string | null; contactId: string | null; contactName: string | null; leadId: string | null;
  bookingTypeId: string | null; guestName: string | null; guestEmail: string | null; guestPhone: string | null; guestNotes: string | null; guestToken: string | null;
  status: "confirmed" | "cancelled"; startDay: string; endDay: string;
  createdBy: string | null; createdAt: string; updatedAt: string; attendees: Attendee[];
};
export type EventInput = Partial<Pick<CalEvent,
  "title" | "description" | "location" | "link" | "startAt" | "endAt" | "allDay" | "busy" | "color" | "private" | "repeat" | "repeatUntil" |
  "exdates" | "remindMins" | "guestRemindMins" | "guestAnswers" | "outcome" | "ownerId" | "contactId" | "leadId" | "bookingTypeId" | "guestName" | "guestEmail" | "guestPhone" | "guestNotes" | "status">>;

export type BookingType = {
  id: string; slug: string; name: string; description: string | null; duration: number; step: number; buffer: number;
  minNoticeMins: number; maxDays: number; hosts: string[]; location: string | null; link: string | null; color: string;
  askPhone: boolean; makeLead: boolean; guestRemindMins: number | null; questions: Question[]; active: boolean; createdBy: string | null; createdAt: string; updatedAt: string;
};
export type BookingInput = Partial<Omit<BookingType, "id" | "createdBy" | "createdAt" | "updatedAt">>;

const now = () => new Date().toISOString();
let ready = false;
function d() {
  const g = getDb();
  if (!ready) {
    g.exec(`
      CREATE TABLE IF NOT EXISTS CalEvent (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT, location TEXT, link TEXT,
        startAt TEXT NOT NULL, endAt TEXT NOT NULL, allDay INTEGER NOT NULL DEFAULT 0, busy INTEGER NOT NULL DEFAULT 1,
        color TEXT, private INTEGER NOT NULL DEFAULT 0, repeat TEXT NOT NULL DEFAULT 'none', repeatUntil TEXT, exdates TEXT NOT NULL DEFAULT '[]',
        remindMins INTEGER, ownerId TEXT NOT NULL, contactId TEXT, leadId TEXT, bookingTypeId TEXT,
        guestName TEXT, guestEmail TEXT, guestPhone TEXT, guestNotes TEXT, guestToken TEXT,
        status TEXT NOT NULL DEFAULT 'confirmed', startDay TEXT NOT NULL, endDay TEXT NOT NULL,
        createdBy TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_calevent_owner ON CalEvent(ownerId);
      CREATE INDEX IF NOT EXISTS idx_calevent_days ON CalEvent(startDay, endDay);
      CREATE INDEX IF NOT EXISTS idx_calevent_repeat ON CalEvent(repeat);
      CREATE INDEX IF NOT EXISTS idx_calevent_lead ON CalEvent(leadId);
      CREATE INDEX IF NOT EXISTS idx_calevent_contact ON CalEvent(contactId);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_calevent_token ON CalEvent(guestToken);
      CREATE TABLE IF NOT EXISTS CalAttendee (
        eventId TEXT NOT NULL REFERENCES CalEvent(id) ON DELETE CASCADE, userId TEXT NOT NULL,
        response TEXT NOT NULL DEFAULT 'pending', PRIMARY KEY (eventId, userId)
      );
      CREATE INDEX IF NOT EXISTS idx_calatt_user ON CalAttendee(userId);
      CREATE TABLE IF NOT EXISTS CalReminder (
        eventId TEXT NOT NULL, occ TEXT NOT NULL, sentAt TEXT NOT NULL, PRIMARY KEY (eventId, occ)
      );
      CREATE TABLE IF NOT EXISTS CalBookingType (
        id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT,
        duration INTEGER NOT NULL DEFAULT 30, step INTEGER NOT NULL DEFAULT 30, buffer INTEGER NOT NULL DEFAULT 0,
        minNoticeMins INTEGER NOT NULL DEFAULT 240, maxDays INTEGER NOT NULL DEFAULT 30, hosts TEXT NOT NULL DEFAULT '[]',
        location TEXT, link TEXT, color TEXT NOT NULL DEFAULT '#2563eb', askPhone INTEGER NOT NULL DEFAULT 1, makeLead INTEGER NOT NULL DEFAULT 1,
        active INTEGER NOT NULL DEFAULT 1, createdBy TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
      );
    `);
    const has = (table: string, col: string) => (g.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === col);
    // Customer reminders came later. Pages made before stay without them until someone switches them on.
    if (!has("CalEvent", "guestRemindMins")) g.exec("ALTER TABLE CalEvent ADD COLUMN guestRemindMins INTEGER");
    if (!has("CalBookingType", "guestRemindMins")) g.exec("ALTER TABLE CalBookingType ADD COLUMN guestRemindMins INTEGER");
    if (!has("CalEvent", "guestAnswers")) g.exec("ALTER TABLE CalEvent ADD COLUMN guestAnswers TEXT NOT NULL DEFAULT '[]'");
    if (!has("CalEvent", "outcome")) g.exec("ALTER TABLE CalEvent ADD COLUMN outcome TEXT");
    if (!has("CalBookingType", "questions")) g.exec("ALTER TABLE CalBookingType ADD COLUMN questions TEXT NOT NULL DEFAULT '[]'");
    ready = true;
  }
  return g;
}

type Row = Record<string, unknown>;
const json = <T,>(v: unknown, fallback: T): T => { try { return v ? (JSON.parse(String(v)) as T) : fallback; } catch { return fallback; } };

function attendeesOf(ids: string[]): Map<string, Attendee[]> {
  const out = new Map<string, Attendee[]>();
  if (!ids.length) return out;
  const rows = d().prepare(`SELECT a.eventId, a.userId, a.response, u.name FROM CalAttendee a LEFT JOIN User u ON u.id = a.userId
    WHERE a.eventId IN (${ids.map(() => "?").join(",")}) ORDER BY u.name`).all(...ids) as { eventId: string; userId: string; response: Response; name: string | null }[];
  for (const r of rows) {
    if (!out.has(r.eventId)) out.set(r.eventId, []);
    out.get(r.eventId)!.push({ userId: r.userId, name: r.name ?? "Former member", response: r.response });
  }
  return out;
}
const SELECT = `SELECT e.*, u.name AS ownerName, c.name AS contactName FROM CalEvent e
  LEFT JOIN User u ON u.id = e.ownerId LEFT JOIN Contact c ON c.id = e.contactId`;
function toEvents(rows: Row[]): CalEvent[] {
  const att = attendeesOf(rows.map((r) => String(r.id)));
  return rows.map((r) => ({
    ...(r as unknown as CalEvent),
    allDay: !!r.allDay, busy: !!r.busy, private: !!r.private, exdates: json<string[]>(r.exdates, []), guestAnswers: json<Answer[]>(r.guestAnswers, []),
    attendees: att.get(String(r.id)) ?? [],
  }));
}

export const events = {
  get(id: string): CalEvent | null { return toEvents(d().prepare(`${SELECT} WHERE e.id = ?`).all(id) as Row[])[0] ?? null; },
  byToken(token: string): CalEvent | null {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
    return toEvents(d().prepare(`${SELECT} WHERE e.guestToken = ?`).all(token) as Row[])[0] ?? null;
  },
  /**
   * Events of these people (as owner or guest) that touch IST days from..to, confirmed only unless asked.
   * `people` null = everyone's.
   */
  inRange(people: string[] | null, from: string, to: string, opts: { cancelled?: boolean } = {}): CalEvent[] {
    const who = people === null ? "" : people.length
      ? `AND (e.ownerId IN (${people.map(() => "?").join(",")}) OR e.id IN (SELECT eventId FROM CalAttendee WHERE userId IN (${people.map(() => "?").join(",")})))`
      : "AND 0";
    const args = people === null ? [] : [...people, ...people];
    const rows = d().prepare(`${SELECT} WHERE (${opts.cancelled ? "1" : "e.status = 'confirmed'"})
      AND ((e.repeat = 'none' AND e.startDay <= ? AND e.endDay >= ?) OR (e.repeat <> 'none' AND e.startDay <= ? AND (e.repeatUntil IS NULL OR e.repeatUntil >= ?)))
      ${who} ORDER BY e.startDay, e.startAt`).all(to, from, to, from, ...args) as Row[];
    return toEvents(rows);
  },
  /** Linked to a lead or contact (newest first) */
  forRecord(f: { leadId?: string; contactId?: string }): CalEvent[] {
    const col = f.leadId ? "leadId" : "contactId";
    return toEvents(d().prepare(`${SELECT} WHERE e.${col} = ? ORDER BY e.startDay DESC LIMIT 100`).all(f.leadId ?? f.contactId) as Row[]);
  },
  create(v: EventInput & { title: string; startAt: string; endAt: string; ownerId: string }, attendees: string[], by: string | null, opts: { guestToken?: boolean } = {}): CalEvent {
    const id = createId(), t = now();
    const allDay = !!v.allDay;
    const { startDay, endDay } = span({ startAt: v.startAt, endAt: v.endAt, allDay });
    d().transaction(() => {
      d().prepare(`INSERT INTO CalEvent (id, title, description, location, link, startAt, endAt, allDay, busy, color, private, repeat, repeatUntil, exdates,
        remindMins, ownerId, contactId, leadId, bookingTypeId, guestName, guestEmail, guestPhone, guestNotes, guestToken, status, startDay, endDay, createdBy, createdAt, updatedAt, guestRemindMins, guestAnswers)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        id, v.title, v.description ?? null, v.location ?? null, v.link ?? null, v.startAt, v.endAt, allDay ? 1 : 0, (v.busy ?? !allDay) ? 1 : 0,
        v.color ?? null, v.private ? 1 : 0, v.repeat ?? "none", v.repeatUntil ?? null, JSON.stringify(v.exdates ?? []), v.remindMins ?? null,
        v.ownerId, v.contactId ?? null, v.leadId ?? null, v.bookingTypeId ?? null, v.guestName ?? null, v.guestEmail ?? null, v.guestPhone ?? null,
        v.guestNotes ?? null, opts.guestToken ? crypto.randomBytes(18).toString("base64url") : null, v.status ?? "confirmed", startDay, endDay, by, t, t, v.guestRemindMins ?? null, JSON.stringify(v.guestAnswers ?? []));
      skipLateGuestReminder(id, v.startAt, v.guestRemindMins);
      setAttendees(id, attendees.filter((u) => u !== v.ownerId), v.ownerId);
    })();
    return events.get(id)!;
  },
  update(id: string, v: EventInput, attendees?: string[]): CalEvent | null {
    const cur = events.get(id);
    if (!cur) return null;
    const next = { ...cur, ...v };
    // A new time is a new meeting to turn up to
    if (v.outcome === undefined && v.startAt !== undefined && v.startAt !== cur.startAt) next.outcome = null;
    const { startDay, endDay } = span(next);
    const cols = ["title", "description", "location", "link", "startAt", "endAt", "allDay", "busy", "color", "private", "repeat", "repeatUntil", "exdates",
      "remindMins", "guestRemindMins", "outcome", "ownerId", "contactId", "leadId", "guestName", "guestEmail", "guestPhone", "guestNotes", "status"] as const;
    const val = (k: (typeof cols)[number]) => {
      const x = next[k];
      return typeof x === "boolean" ? (x ? 1 : 0) : Array.isArray(x) ? JSON.stringify(x) : x ?? null;
    };
    d().transaction(() => {
      d().prepare(`UPDATE CalEvent SET ${cols.map((c) => `${c} = ?`).join(", ")}, startDay = ?, endDay = ?, updatedAt = ? WHERE id = ?`)
        .run(...cols.map(val), startDay, endDay, now(), id);
      // A new time asks everyone again; a reminder already sent for the old time shouldn't block the new one
      if (v.startAt !== undefined && v.startAt !== cur.startAt) {
        d().prepare("UPDATE CalAttendee SET response = 'pending' WHERE eventId = ? AND response <> 'no'").run(id);
        d().prepare("DELETE FROM CalReminder WHERE eventId = ?").run(id);
        skipLateGuestReminder(id, next.startAt, next.guestRemindMins);
      }
      if (attendees) setAttendees(id, attendees.filter((u) => u !== next.ownerId), next.ownerId);
    })();
    return events.get(id);
  },
  respond(id: string, userId: string, response: Response) {
    d().prepare("UPDATE CalAttendee SET response = ? WHERE eventId = ? AND userId = ?").run(response, id, userId);
  },
  remove(id: string) { d().transaction(() => { d().prepare("DELETE FROM CalReminder WHERE eventId = ?").run(id); d().prepare("DELETE FROM CalEvent WHERE id = ?").run(id); })(); },
  /** Repeating events still running, for the reminder job */
  upcoming(from: string, to: string): CalEvent[] { return events.inRange(null, from, to).filter((e) => e.remindMins != null); },
  /** Meetings customers booked themselves, for these people (null = everyone's): coming up soonest first, the rest latest first */
  bookings(people: string[] | null, when: "upcoming" | "past" | "cancelled", limit = 100, at = now()): CalEvent[] {
    const who = people === null ? "" : `AND (e.ownerId IN (${people.map(() => "?").join(",") || "NULL"}) OR e.id IN (SELECT eventId FROM CalAttendee WHERE userId IN (${people.map(() => "?").join(",") || "NULL"})))`;
    const where = when === "cancelled" ? "e.status = 'cancelled' AND ? <> ''" : `e.status = 'confirmed' AND e.endAt ${when === "upcoming" ? ">=" : "<"} ?`;
    return toEvents(d().prepare(`${SELECT} WHERE e.bookingTypeId IS NOT NULL AND ${where} ${who} ORDER BY e.startAt ${when === "upcoming" ? "ASC" : "DESC"} LIMIT ?`)
      .all(at, ...(people ? [...people, ...people] : []), limit) as Row[]);
  },
  /** Bookings between two IST days whose customer should get a reminder email */
  guestReminders(from: string, to: string): CalEvent[] {
    return toEvents(d().prepare(`${SELECT} WHERE e.status = 'confirmed' AND e.guestRemindMins IS NOT NULL AND e.guestEmail IS NOT NULL AND e.allDay = 0
      AND e.repeat = 'none' AND e.startDay BETWEEN ? AND ?`).all(from, to) as Row[]);
  },
  reminded(eventId: string, occ: string): boolean { return !!d().prepare("SELECT 1 FROM CalReminder WHERE eventId = ? AND occ = ?").get(eventId, occ); },
  markReminded(eventId: string, occ: string) { d().prepare("INSERT OR IGNORE INTO CalReminder (eventId, occ, sentAt) VALUES (?,?,?)").run(eventId, occ, now()); },
  pruneReminders(before: string) { d().prepare("DELETE FROM CalReminder WHERE sentAt < ?").run(before); },
  /** Bookings a host has from a day on (for sharing bookings out fairly) */
  bookingCount(userId: string, from: string): number {
    return (d().prepare("SELECT COUNT(*) AS n FROM CalEvent WHERE ownerId = ? AND bookingTypeId IS NOT NULL AND status = 'confirmed' AND startDay >= ?").get(userId, from) as { n: number }).n;
  },
};

/** The key a customer's reminder is logged under, next to the team's reminders */
export const GUEST_REMINDER = "guest";
/** Booked or moved inside the reminder time: the confirmation email has just gone, so a reminder on top would be noise */
function skipLateGuestReminder(eventId: string, startAt: string, mins: number | null | undefined) {
  if (mins != null && Date.parse(startAt) - mins * 60_000 <= Date.now()) events.markReminded(eventId, GUEST_REMINDER);
}

/** Keeps the guest list as given; people already there keep their answer. The owner is never a guest of their own event. */
function setAttendees(eventId: string, userIds: string[], ownerId: string) {
  const want = [...new Set(userIds)].filter((u) => u !== ownerId);
  const have = (d().prepare("SELECT userId FROM CalAttendee WHERE eventId = ?").all(eventId) as { userId: string }[]).map((r) => r.userId);
  for (const u of have) if (!want.includes(u)) d().prepare("DELETE FROM CalAttendee WHERE eventId = ? AND userId = ?").run(eventId, u);
  for (const u of want) if (!have.includes(u)) d().prepare("INSERT INTO CalAttendee (eventId, userId, response) VALUES (?, ?, 'pending')").run(eventId, u);
}

/** Every time an event happens between two IST days */
export const occurrencesOf = (e: CalEvent, from: string, to: string): Occurrence[] => occurrences(e, from, to);

// ── working hours (per person) ───────────────────────────────────────────────

export function hoursOf(userId: string): Hours {
  return cleanHours(json(db.settings.get(`cal.hours.${userId}`), null)) ?? DEFAULT_HOURS;
}
export const setHours = (userId: string, h: Hours) => db.settings.set(`cal.hours.${userId}`, JSON.stringify(h));

// ── booking pages ────────────────────────────────────────────────────────────

const toType = (r: Row): BookingType => ({ ...(r as unknown as BookingType), hosts: json<string[]>(r.hosts, []), questions: json<Question[]>(r.questions, []), askPhone: !!r.askPhone, makeLead: !!r.makeLead, active: !!r.active });
export const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

export const bookingTypes = {
  all(): BookingType[] { return (d().prepare("SELECT * FROM CalBookingType ORDER BY active DESC, name").all() as Row[]).map(toType); },
  get(id: string): BookingType | null { const r = d().prepare("SELECT * FROM CalBookingType WHERE id = ?").get(id) as Row | undefined; return r ? toType(r) : null; },
  bySlug(slug: string): BookingType | null { const r = d().prepare("SELECT * FROM CalBookingType WHERE slug = ?").get(slug) as Row | undefined; return r ? toType(r) : null; },
  slugTaken(slug: string, exceptId = "") { return !!d().prepare("SELECT 1 FROM CalBookingType WHERE slug = ? AND id <> ?").get(slug, exceptId); },
  /** A free web address from a name: "site-visit", then "site-visit-2"… */
  freeSlug(name: string, exceptId = ""): string {
    const base = slugify(name) || "meeting";
    for (let i = 1; ; i++) { const s = i === 1 ? base : `${base}-${i}`; if (!bookingTypes.slugTaken(s, exceptId)) return s; }
  },
  save(v: BookingInput & { name: string; slug: string; hosts: string[] }, by: string | null, id?: string): BookingType {
    const t = now();
    const cur = id ? bookingTypes.get(id) : null;
    const x = { duration: 30, step: 30, buffer: 0, minNoticeMins: 240, maxDays: 30, color: "#2563eb", askPhone: true, makeLead: true, guestRemindMins: 1440 as number | null, questions: [] as Question[], active: true, description: null, location: null, link: null, ...(cur ?? {}), ...v };
    const vals = [x.slug, x.name, x.description ?? null, x.duration, x.step, x.buffer, x.minNoticeMins, x.maxDays, JSON.stringify(x.hosts), x.location ?? null, x.link ?? null, x.color, x.askPhone ? 1 : 0, x.makeLead ? 1 : 0, x.guestRemindMins ?? null, JSON.stringify(x.questions), x.active ? 1 : 0];
    if (cur) {
      d().prepare(`UPDATE CalBookingType SET slug=?, name=?, description=?, duration=?, step=?, buffer=?, minNoticeMins=?, maxDays=?, hosts=?, location=?, link=?, color=?, askPhone=?, makeLead=?, guestRemindMins=?, questions=?, active=?, updatedAt=? WHERE id=?`).run(...vals, t, cur.id);
      return bookingTypes.get(cur.id)!;
    }
    const nid = createId();
    d().prepare(`INSERT INTO CalBookingType (slug, name, description, duration, step, buffer, minNoticeMins, maxDays, hosts, location, link, color, askPhone, makeLead, guestRemindMins, questions, active, id, createdBy, createdAt, updatedAt)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(...vals, nid, by, t, t);
    return bookingTypes.get(nid)!;
  },
  remove(id: string) { d().prepare("DELETE FROM CalBookingType WHERE id = ?").run(id); },
};
