/**
 * DBS Easy Calendar: who may do what, input checks, what each person sees of the team's calendars, dates from
 * the other apps, free times for booking pages, bookings, invites and reminders.
 */
import { NextRequest, NextResponse } from "next/server";
import db, { toPublicUser, type PublicUser } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { userHasApp } from "@/lib/apps";
import { acceptsIncoming, enabledModules } from "@/lib/licence";
import { notify } from "@/lib/notifications";
import { appUrl } from "@/lib/app-url";
import { getBrand } from "@/lib/config";
import { escapeHtml, isMailConfigured, sendMail } from "@/lib/mailer";
import { GUEST_REMINDER, bookingTypes, events, hoursOf, type Answer, type BookingType, type CalEvent, type EventInput, type Outcome, type Question, type Response } from "@/lib/calendar-db";
import {
  REPEATS, addDays, freeSlots, isDate, isInstant, istDate, occurrences, todayIst, type Busy, type Occurrence, type Repeat,
} from "@/lib/calendar-time";

export type CalRole = "manager" | "member";
export const calRole = (u: Pick<PublicUser, "role" | "appRoles">): CalRole => (u.role === "admin" || u.appRoles?.calendar === "manager" ? "manager" : "member");
export const calOn = () => enabledModules().includes("calendar");

/** Signed in with Calendar. `need: "manage"` = Calendar managers and admins. */
export function requireCal(req: NextRequest, need: "read" | "manage" = "read"): { user: PublicUser; role: CalRole } | { error: NextResponse } {
  const auth = requireUser(req);
  if ("error" in auth) return auth;
  if (!calOn()) return { error: NextResponse.json({ error: "Calendar is switched off" }, { status: 404 }) };
  if (!userHasApp(auth.user, "calendar")) return { error: NextResponse.json({ error: "You don't have access to Calendar" }, { status: 403 }) };
  const role = calRole(auth.user);
  if (need === "manage" && role !== "manager") return { error: NextResponse.json({ error: "Only Calendar managers can do that" }, { status: 403 }) };
  return { user: auth.user, role };
}
export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
export const notFound = () => bad("Not found", 404);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);

/** Active people who can use Calendar */
export function calPeople(): { id: string; name: string }[] {
  return db.user.findAll().filter((u) => u.active).map(toPublicUser).filter((u) => userHasApp(u, "calendar")).map((u) => ({ id: u.id, name: u.name }));
}

// ── events: input ────────────────────────────────────────────────────────────

const COLOR = /^#[0-9a-f]{6}$/i;
const REMINDERS = [0, 5, 10, 15, 30, 60, 120, 1440];
const GUEST_REMINDERS = [60, 180, 1440, 2880];
const url = (v: unknown) => { const s = str(v, 500); if (!s) return null; try { const u = new URL(s); return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null; } catch { return null; } };

/** Event details from a request. `partial` keeps what isn't sent. */
export function cleanEvent(b: Record<string, unknown>, cur: CalEvent | null): { error: string } | { value: EventInput; attendees?: string[] } {
  const v: EventInput = {};
  if (!cur || b.title !== undefined) { const t = str(b.title, 200); if (!t) return { error: "Give it a title, like “Site visit” or “Call with Ravi”" }; v.title = t; }
  for (const k of ["description", "location", "guestNotes"] as const) if (b[k] !== undefined) v[k] = str(b[k], k === "location" ? 300 : 5000) || null;
  if (b.link !== undefined) { v.link = url(b.link); if (b.link && !v.link) return { error: "The meeting link should start with https://" }; }
  if (b.allDay !== undefined) v.allDay = !!b.allDay;
  const allDay = v.allDay ?? cur?.allDay ?? false;
  if (!cur || b.startAt !== undefined || b.endAt !== undefined || b.allDay !== undefined) {
    const s = b.startAt ?? cur?.startAt, e = b.endAt ?? cur?.endAt;
    if (allDay) {
      const sd = typeof s === "string" ? s.slice(0, 10) : "", ed = typeof e === "string" ? e.slice(0, 10) : sd;
      if (!isDate(sd) || !isDate(ed)) return { error: "Pick the day" };
      if (ed < sd) return { error: "It can't end before it starts" };
      v.startAt = sd; v.endAt = ed;
    } else {
      if (!isInstant(s) || !isInstant(e)) return { error: "Pick a start and end time" };
      if (Date.parse(e) <= Date.parse(s)) return { error: "It has to end after it starts" };
      if (Date.parse(e) - Date.parse(s) > 14 * 864e5) return { error: "Keep a timed event under two weeks, or make it all-day" };
      v.startAt = new Date(s).toISOString(); v.endAt = new Date(e).toISOString();
    }
  }
  if (b.busy !== undefined) v.busy = !!b.busy;
  if (b.private !== undefined) v.private = !!b.private;
  if (b.color !== undefined) v.color = typeof b.color === "string" && COLOR.test(b.color) ? b.color : null;
  if (b.repeat !== undefined) { if (!REPEATS.includes(b.repeat as Repeat)) return { error: "Pick how often it repeats" }; v.repeat = b.repeat as Repeat; }
  if (b.repeatUntil !== undefined) { v.repeatUntil = isDate(b.repeatUntil) ? b.repeatUntil : null; }
  if (b.remindMins !== undefined) v.remindMins = b.remindMins === null || b.remindMins === "" ? null : REMINDERS.includes(Number(b.remindMins)) ? Number(b.remindMins) : null;
  if (b.contactId !== undefined) v.contactId = typeof b.contactId === "string" && db.contact.findById(b.contactId) ? b.contactId : null;
  if (b.leadId !== undefined) v.leadId = typeof b.leadId === "string" && db.lead.findById(b.leadId) ? b.leadId : null;
  if (b.guestName !== undefined) v.guestName = str(b.guestName, 120) || null;
  if (b.guestEmail !== undefined) { const m = str(b.guestEmail, 200)?.toLowerCase() || null; if (m && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m)) return { error: "That guest email doesn't look right" }; v.guestEmail = m; }
  if (b.guestPhone !== undefined) v.guestPhone = str(b.guestPhone, 30) || null;
  const known = new Set(calPeople().map((p) => p.id));
  if (b.ownerId !== undefined) { if (typeof b.ownerId !== "string" || !known.has(b.ownerId)) return { error: "Pick whose calendar it goes on" }; v.ownerId = b.ownerId; }
  const attendees = Array.isArray(b.attendees) ? [...new Set(b.attendees.map(String))].filter((id) => known.has(id)).slice(0, 50) : undefined;
  const rep = v.repeat ?? cur?.repeat ?? "none";
  const until = v.repeatUntil !== undefined ? v.repeatUntil : cur?.repeatUntil;
  if (rep !== "none" && until && until < (v.startAt ?? cur!.startAt).slice(0, 10)) return { error: "“Repeat until” is before the first day" };
  return { value: v, attendees };
}

// ── what someone sees ────────────────────────────────────────────────────────

export const isGuest = (e: CalEvent, uid: string) => e.attendees.some((a) => a.userId === uid);
export const involved = (e: CalEvent, uid: string) => e.ownerId === uid || isGuest(e, uid);
/** Full details: your own and ones you're invited to; managers see the team's too, except private ones */
export const seesDetails = (u: PublicUser, e: CalEvent) => involved(e, u.id) || (calRole(u) === "manager" && !e.private);
/** Change time, title, guests: the owner, or a manager for a non-private event */
export const canEdit = (u: PublicUser, e: CalEvent) => e.ownerId === u.id || (calRole(u) === "manager" && !e.private);

export type Item = {
  id: string; eventId: string | null; occ: string | null; kind: "event" | "busy" | "task" | "followup" | "ptask" | "project" | "leave" | "holiday" | "invoice";
  title: string; start: string; end: string; allDay: boolean; color: string | null; people: string[]; href: string | null;
  repeat?: Repeat; editable?: boolean; response?: Response | null; location?: string | null; link?: string | null; guest?: string | null; booking?: boolean; sub?: string | null;
};

/** One occurrence as this person may see it */
export function shapeOcc(u: PublicUser, e: CalEvent, o: Occurrence): Item {
  const people = [e.ownerId, ...e.attendees.filter((a) => a.response !== "no").map((a) => a.userId)];
  const base = { id: `${e.id}:${o.key}`, eventId: e.id, occ: o.key, start: o.start, end: o.end, allDay: e.allDay, people };
  if (!seesDetails(u, e)) return { ...base, eventId: null, occ: null, kind: "busy", title: "Busy", color: null, href: null };
  return {
    ...base, kind: "event", title: e.title, color: e.color, href: null, repeat: e.repeat, editable: canEdit(u, e),
    response: e.ownerId === u.id ? null : e.attendees.find((a) => a.userId === u.id)?.response ?? null,
    location: e.location, link: e.link, guest: e.guestName ?? e.contactName, booking: !!e.bookingTypeId,
  };
}

/** Event details as this person may see them (null = not theirs to see) */
export function shapeEvent(u: PublicUser, e: CalEvent) {
  if (!seesDetails(u, e)) return null;
  return { ...e, guestToken: undefined, editable: canEdit(u, e), mine: e.ownerId === u.id };
}

/** Dates from the other apps this person can open, as read-only items on their own calendar */
export async function overlays(u: PublicUser, from: string, to: string, layers: Set<string>): Promise<Item[]> {
  const mods = enabledModules();
  const has = (m: string) => mods.includes(m as never) && userHasApp(u, m);
  const out: Item[] = [];
  const day = (iso: string) => (iso.length > 10 ? istDate(iso) : iso);
  const inRange = (d: string) => d >= from && d <= to;
  const safe = async (f: () => void | Promise<void>) => { try { await f(); } catch (e) { console.warn("[calendar] overlay:", e instanceof Error ? e.message : e); } };

  if (has("crm") && layers.has("crm")) await safe(async () => {
    const { canSeeTask } = await import("@/lib/access");
    for (const t of db.task.list({ status: "open" })) {
      if (!t.dueAt || !inRange(day(t.dueAt)) || !(t.assigneeId === u.id || (!t.assigneeId && t.createdBy === u.id)) || !canSeeTask(u, t)) continue;
      const timed = t.dueAt.length > 10;
      out.push({ id: `task:${t.id}`, eventId: null, occ: null, kind: "task", title: t.title, sub: t.leadName, start: timed ? t.dueAt : day(t.dueAt), end: timed ? new Date(Date.parse(t.dueAt) + 30 * 60000).toISOString() : day(t.dueAt), allDay: !timed, color: null, people: [u.id], href: t.leadId ? `/crm/leads/${t.leadId}` : "/crm/tasks" });
    }
    const closed = new Set(db.stage.findMany().filter((s) => s.type === "won" || s.type === "lost").map((s) => s.id));
    const rows = db.query<{ id: string; name: string; nextFollowUpAt: string; stageId: string }>(
      "SELECT id, name, nextFollowUpAt, stageId FROM Lead WHERE assignedTo = ? AND nextFollowUpAt IS NOT NULL AND nextFollowUpAt >= ? AND nextFollowUpAt < ?",
      u.id, new Date(Date.parse(from + "T00:00:00Z") - 864e5).toISOString(), new Date(Date.parse(to + "T00:00:00Z") + 2 * 864e5).toISOString());
    for (const l of rows) {
      if (closed.has(l.stageId) || !inRange(day(l.nextFollowUpAt))) continue;
      out.push({ id: `fu:${l.id}`, eventId: null, occ: null, kind: "followup", title: `Follow up: ${l.name}`, start: l.nextFollowUpAt, end: new Date(Date.parse(l.nextFollowUpAt) + 15 * 60000).toISOString(), allDay: false, color: null, people: [u.id], href: `/crm/leads/${l.id}` });
    }
  });

  if (has("projects") && layers.has("projects")) await safe(async () => {
    const p = await import("@/lib/projects-db");
    for (const t of p.listTasks({ assigneeId: u.id, open: true, viewer: u })) {
      if (!t.dueDate || !inRange(t.dueDate.slice(0, 10))) continue;
      out.push({ id: `ptask:${t.id}`, eventId: null, occ: null, kind: "ptask", title: t.title, sub: t.projectName, start: t.dueDate.slice(0, 10), end: t.dueDate.slice(0, 10), allDay: true, color: null, people: [u.id], href: t.projectId ? `/projects/p/${t.projectId}` : "/projects/tasks" });
    }
    for (const pr of p.listProjects(u, {})) {
      if (!pr.dueDate || !inRange(pr.dueDate) || pr.status === "completed" || pr.status === "cancelled" || !(pr.ownerId === u.id || pr.members.includes(u.id))) continue;
      out.push({ id: `proj:${pr.id}`, eventId: null, occ: null, kind: "project", title: `Due: ${pr.name}`, start: pr.dueDate, end: pr.dueDate, allDay: true, color: pr.color, people: [u.id], href: `/projects/p/${pr.id}` });
    }
  });

  if (mods.includes("hr") && layers.has("hr")) await safe(async () => {
    const hr = await import("@/lib/hr-db");
    // Holidays are for everyone; leave is the person's own, or everyone's for HR managers
    for (const h of hr.hrSettings().holidays) if (inRange(h.date)) out.push({ id: `hol:${h.date}`, eventId: null, occ: null, kind: "holiday", title: h.name, start: h.date, end: h.date, allDay: true, color: null, people: [], href: null });
    if (!userHasApp(u, "hr")) return;
    const manager = u.role === "admin" || u.appRoles?.hr === "manager";
    const me = hr.staff.byUser(u.id);
    const names = new Map(hr.staff.list(true).map((s) => [s.id, s.name]));
    for (const l of hr.leave.approvedIn(from, to)) {
      if (!manager && l.employeeId !== me?.id) continue;
      out.push({ id: `leave:${l.id}`, eventId: null, occ: null, kind: "leave", title: l.employeeId === me?.id ? "You're on leave" : `${names.get(l.employeeId) ?? "Someone"} on leave`, start: l.fromDate, end: l.toDate, allDay: true, color: null, people: [], href: manager ? "/hr/leave" : "/hr/me" });
    }
  });

  if (has("invoice") && layers.has("invoice")) await safe(async () => {
    const { invoiceRole, canSeeInvoice } = await import("@/lib/invoice-api");
    if (invoiceRole(u) !== "accountant") return;
    const inv = await import("@/lib/invoice-db");
    for (const r of inv.listInvoices({ type: "invoice", limit: 2000 })) {
      if (!r.dueDate || !inRange(r.dueDate) || r.total - r.paid <= 0 || ["draft", "cancelled", "paid"].includes(r.status) || !canSeeInvoice(u, r)) continue;
      out.push({ id: `inv:${r.id}`, eventId: null, occ: null, kind: "invoice", title: `${r.number} due`, sub: `${r.customerName} · ₹${((r.total - r.paid) / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`, start: r.dueDate, end: r.dueDate, allDay: true, color: null, people: [], href: `/invoicing/invoices/${r.id}` });
    }
  });
  return out;
}

// ── free and busy ────────────────────────────────────────────────────────────

/** When someone is taken between two IST days: their busy events, plus HR holidays and their approved leave */
export async function busyOf(userId: string, from: string, to: string, exceptEventId?: string): Promise<Busy[]> {
  const out: Busy[] = [];
  for (const e of events.inRange([userId], from, to)) {
    if (!e.busy || e.id === exceptEventId) continue;
    if (e.ownerId !== userId && e.attendees.find((a) => a.userId === userId)?.response === "no") continue;
    for (const o of occurrences(e, from, to)) {
      out.push(e.allDay ? { start: Date.parse(o.startDay + "T00:00:00+05:30"), end: Date.parse(addDays(o.endDay, 1) + "T00:00:00+05:30") } : { start: Date.parse(o.start), end: Date.parse(o.end) });
    }
  }
  if (enabledModules().includes("hr")) {
    try {
      const hr = await import("@/lib/hr-db");
      const days = new Set(hr.hrSettings().holidays.map((h) => h.date));
      const me = hr.staff.byUser(userId);
      if (me) for (const l of hr.leave.approvedIn(from, to)) if (l.employeeId === me.id) for (let d = l.fromDate; d <= l.toDate; d = addDays(d, 1)) days.add(d);
      for (const d of days) out.push({ start: Date.parse(d + "T00:00:00+05:30"), end: Date.parse(addDays(d, 1) + "T00:00:00+05:30") });
    } catch { /* HR not set up */ }
  }
  return out;
}

/** Open times on a booking page, by IST day, with the hosts free at each. `exceptEventId`: a booking being moved doesn't block itself. */
export async function bookingSlots(t: BookingType, from: string, days: number, now = Date.now(), exceptEventId?: string) {
  const to = addDays(from, days - 1);
  const rules = { duration: t.duration, step: t.step, buffer: t.buffer, minNoticeMins: t.minNoticeMins, maxDays: t.maxDays };
  const hosts = t.hosts.filter((h) => calPeople().some((p) => p.id === h));
  const per = await Promise.all(hosts.map(async (h) => ({ h, hours: hoursOf(h), busy: await busyOf(h, addDays(from, -1), addDays(to, 1), exceptEventId) })));
  const out: { date: string; slots: { at: string; hosts: string[] }[] }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const by = new Map<number, string[]>();
    for (const p of per) for (const s of freeSlots(d, p.hours, p.busy, rules, now)) by.set(s, [...(by.get(s) ?? []), p.h]);
    out.push({ date: d, slots: [...by.entries()].sort((a, b) => a[0] - b[0]).map(([s, hs]) => ({ at: new Date(s).toISOString(), hosts: hs })) });
  }
  return out;
}

// ── booking ──────────────────────────────────────────────────────────────────

export type Guest = { name: string; email: string | null; phone: string | null; notes: string | null; answers?: Answer[] };

/** The booking page's own questions, from the editor. Unfinished ones are dropped. */
function cleanQuestions(v: unknown): Question[] {
  if (!Array.isArray(v)) return [];
  const out: Question[] = [];
  for (const x of v.slice(0, 8) as Record<string, unknown>[]) {
    const label = str(x?.label, 200);
    if (!label) continue;
    const options = Array.isArray(x.options) ? [...new Set(x.options.map((o) => String(o).trim().slice(0, 100)).filter(Boolean))].slice(0, 12) : [];
    const kind = x.kind === "long" || (x.kind === "choice" && options.length > 1) ? x.kind : "text";
    out.push({ id: `q${out.length + 1}`, label, kind, options: kind === "choice" ? options : [], required: !!x.required });
  }
  return out;
}
/** A customer's answers, checked against the page's questions */
export function cleanAnswers(t: BookingType, v: unknown): { error: string } | { answers: Answer[] } {
  const given = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const answers: Answer[] = [];
  for (const q of t.questions) {
    const a = str(given[q.id], q.kind === "long" ? 1000 : 300) ?? "";
    if (!a) { if (q.required) return { error: `Please answer: ${q.label}` }; continue; }
    if (q.kind === "choice" && !q.options.includes(a)) return { error: `Please pick an answer: ${q.label}` };
    answers.push({ q: q.label, a });
  }
  return { answers };
}

/**
 * One booking at a time: checking a time is free and taking it can't overlap with another customer doing the
 * same. On globalThis because each API route may load its own copy of this file.
 */
const locks = globalThis as unknown as { __calBooking?: Promise<unknown> };
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const run = (locks.__calBooking ?? Promise.resolve()).then(work, work);
  locks.__calBooking = run.catch(() => undefined);
  return run;
}
const TAKEN = "Sorry, that time was just taken. Please pick another.";

/** Book a time on a booking page: checks it's still free, picks a host, files the customer, tells everyone. */
export async function book(t: BookingType, at: string, g: Guest, ctx: { ip?: string | null; userAgent?: string | null; track?: Record<string, string> } = {}): Promise<{ error: string } | { event: CalEvent }> {
  const start = Date.parse(at);
  if (!isInstant(at) || isNaN(start)) return { error: "Pick a time" };
  const day = istDate(start);
  const taken = await oneAtATime(async () => {
    const slots = (await bookingSlots(t, day, 1)).find((d) => d.date === day)?.slots ?? [];
    const slot = slots.find((s) => Date.parse(s.at) === start);
    if (!slot) return null;
    // Share bookings out: the free host with the fewest coming up
    const today = todayIst();
    const host = slot.hosts.map((h, i) => ({ h, i, n: events.bookingCount(h, today) })).sort((a, b) => a.n - b.n || a.i - b.i)[0].h;
    return events.create({
      title: `${t.name}: ${g.name}`, description: null, location: t.location, link: t.link, startAt: new Date(start).toISOString(), endAt: new Date(start + t.duration * 60000).toISOString(),
      allDay: false, busy: true, color: t.color, ownerId: host, bookingTypeId: t.id, guestName: g.name, guestEmail: g.email, guestPhone: g.phone, guestNotes: g.notes,
      remindMins: 30, guestRemindMins: t.guestRemindMins, guestAnswers: g.answers ?? [],
    }, [], null, { guestToken: true });
  });
  if (!taken) return { error: TAKEN };
  const host = taken.ownerId, hostUser = db.user.findById(host);

  // The customer: a CRM lead when the CRM is on (one open lead per phone is respected there), else a contact.
  // A new lead goes to the person taking the meeting, when they use the CRM.
  let leadId: string | null = null, contactId: string | null = null;
  if (t.makeLead && acceptsIncoming("crm")) {
    try {
      const { createLeadFromRaw } = await import("@/lib/inbound");
      const assignTo = hostUser && userHasApp(toPublicUser(hostUser), "crm") ? host : "";
      const r = await createLeadFromRaw({ ...ctx.track, name: g.name, email: g.email ?? "", phone: g.phone ?? "", message: g.notes ?? "", form_name: `Booking: ${t.name}`,
        // An answer fills the CRM's custom field of the same name, if there is one
        custom: Object.fromEntries((g.answers ?? []).map((x) => [x.q, x.a])) },
        { ip: ctx.ip, userAgent: ctx.userAgent }, {}, { tags: [], stage: "", assignTo, wa: null });
      if (r.ok && !r.spam) { leadId = r.id; contactId = db.contact.ensureForLead(r.id); }
    } catch (e) { console.warn("[calendar] booking lead:", e instanceof Error ? e.message : e); }
  }
  if (!contactId) contactId = db.contact.create({ name: g.name, phone: g.phone, email: g.email, labels: ["Lead"], createdBy: host }).contact.id;

  const ev = events.update(taken.id, { leadId, contactId }) ?? taken;
  if (leadId) db.leadNote.add(leadId, null, `Booked “${t.name}” for ${whenText(ev)}${hostUser ? ` with ${hostUser.name}` : ""}${(g.answers ?? []).map((x) => `\n${x.q}: ${x.a}`).join("")}${g.notes ? `\nNote: ${g.notes}` : ""}`, "system");
  void notify([host], { kind: "calendar", title: `New booking: ${g.name}`, body: `${t.name} · ${whenText(ev)}`, url: `/calendar?event=${ev.id}` });
  void emailGuest(ev, "booked");
  return { event: ev };
}

/** Marks whether the customer came (null clears it), and notes it on their lead */
export function setOutcome(e: CalEvent, outcome: Outcome | null, by: PublicUser): { error: string } | { event: CalEvent } {
  if (!e.bookingTypeId || e.status !== "confirmed") return { error: "Only a customer's booking can be marked" };
  if (Date.parse(e.startAt) > Date.now()) return { error: "This meeting hasn't started yet" };
  if (outcome === e.outcome) return { event: e };
  const ev = events.update(e.id, { outcome })!;
  if (ev.leadId && outcome) db.leadNote.add(ev.leadId, by.id, `${outcome === "attended" ? "Came to" : "Didn't show up for"} “${ev.title}” (${whenText(ev)})`, "system");
  return { event: ev };
}

/**
 * The booking page a customer can move this booking on: same rules, same person, same length as the meeting has
 * now. Null when it can't be moved (over, cancelled, or the page is off or deleted).
 */
export function movableOn(e: CalEvent, now = Date.now()): BookingType | null {
  if (e.status !== "confirmed" || e.allDay || e.repeat !== "none" || Date.parse(e.startAt) <= now || !e.bookingTypeId) return null;
  const t = bookingTypes.get(e.bookingTypeId);
  if (!t?.active || !calPeople().some((p) => p.id === e.ownerId)) return null;
  return { ...t, hosts: [e.ownerId], duration: Math.round((Date.parse(e.endAt) - Date.parse(e.startAt)) / 60000) };
}

/** A customer moves their own booking to another free time */
export async function reschedule(id: string, at: string): Promise<{ error: string; status: number } | { event: CalEvent }> {
  const start = Date.parse(at);
  if (!isInstant(at) || isNaN(start)) return { error: "Pick a time", status: 400 };
  const day = istDate(start);
  const r = await oneAtATime(async () => {
    const cur = events.get(id), t = cur && movableOn(cur);
    if (!cur || !t) return { error: "This meeting can't be moved any more", status: 400 };
    if (Date.parse(cur.startAt) === start) return { error: "That's the time you already have", status: 400 };
    const free = (await bookingSlots(t, day, 1, Date.now(), id)).some((d) => d.slots.some((s) => Date.parse(s.at) === start));
    if (!free) return { error: TAKEN, status: 409 };
    return { cur, event: events.update(id, { startAt: new Date(start).toISOString(), endAt: new Date(start + t.duration * 60000).toISOString() })! };
  });
  if ("error" in r) return r as { error: string; status: number };
  const { cur, event: ev } = r, who = ev.guestName ?? "The customer";
  if (ev.leadId) db.leadNote.add(ev.leadId, null, `${who} moved “${ev.title}” from ${whenText(cur)} to ${whenText(ev)}`, "system");
  void notify([ev.ownerId, ...ev.attendees.map((a) => a.userId)], { kind: "calendar", title: `Booking moved: ${ev.guestName ?? ev.title}`, body: `Now ${whenText(ev)}`, url: `/calendar?event=${ev.id}` });
  void emailGuest(ev, "moved");
  return { event: ev };
}

// ── words, emails and invites ───────────────────────────────────────────────

export function whenText(e: Pick<CalEvent, "startAt" | "endAt" | "allDay">) {
  const IST = { timeZone: "Asia/Kolkata" } as const;
  if (e.allDay) {
    const f = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
    return e.startAt === e.endAt ? f(e.startAt) : `${f(e.startAt)} – ${f(e.endAt)}`;
  }
  const s = new Date(e.startAt), en = new Date(e.endAt);
  const date = s.toLocaleDateString("en-IN", { ...IST, weekday: "short", day: "numeric", month: "short" });
  const t = (x: Date) => x.toLocaleTimeString("en-IN", { ...IST, hour: "numeric", minute: "2-digit" }).toLowerCase();
  return `${date}, ${t(s)} – ${t(en)} IST`;
}

const icsEsc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
/** A one-event .ics file to attach to an email (METHOD:REQUEST, or CANCEL) */
export function inviteIcs(e: CalEvent, method: "REQUEST" | "CANCEL", organizer: string) {
  const host = (() => { try { return new URL(appUrl() || "http://localhost").host; } catch { return "localhost"; } })();
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:-//${icsEsc(organizer)}//Calendar//EN`, `METHOD:${method}`, "BEGIN:VEVENT",
    `UID:event-${e.id}@${host}`, `DTSTAMP:${stamp(new Date())}`, `SEQUENCE:${Math.floor(Date.parse(e.updatedAt) / 1000)}`,
    ...(e.allDay ? [`DTSTART;VALUE=DATE:${e.startAt.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${addDays(e.endAt, 1).replace(/-/g, "")}`] : [`DTSTART:${stamp(new Date(e.startAt))}`, `DTEND:${stamp(new Date(e.endAt))}`]),
    `SUMMARY:${icsEsc(e.title)}`, ...(e.location ? [`LOCATION:${icsEsc(e.location)}`] : []), ...(e.link ? [`URL:${e.link}`, `DESCRIPTION:${icsEsc(`Join: ${e.link}`)}`] : []),
    `STATUS:${method === "CANCEL" || e.status === "cancelled" ? "CANCELLED" : "CONFIRMED"}`, "END:VEVENT", "END:VCALENDAR",
  ];
  return lines.join("\r\n") + "\r\n";
}

/** Email the outside guest (booking confirmation, invite, change or cancellation), when email is set up. Never throws. */
export async function emailGuest(e: CalEvent, kind: "booked" | "invite" | "moved" | "cancelled" | "reminder") {
  if (!e.guestEmail || !isMailConfigured()) return;
  try {
    const brand = getBrand();
    const head = { booked: "You're booked", invite: "You're invited", moved: "Your meeting has moved", cancelled: "Your meeting is cancelled", reminder: "Reminder" }[kind];
    const manage = e.guestToken && kind !== "cancelled" ? `${appUrl()}/b/x/${e.guestToken}` : null;
    const change = movableOn(e) ? "Need to change or cancel?" : "Need to cancel?";
    const lines = [
      `${head}: ${e.title.replace(/:\s*[^:]+$/, "") || e.title}`, whenText(e),
      ...(e.location ? [`Where: ${e.location}`] : []), ...(e.link ? [`Join: ${e.link}`] : []),
      ...(manage ? ["", `${change} ${manage}`] : []), "", brand.name,
    ];
    const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#0f172a">
      <p style="font-size:18px;font-weight:700;margin:0 0 8px">${escapeHtml(head)}</p>
      <p style="margin:0 0 4px"><b>${escapeHtml(e.title)}</b></p><p style="margin:0 0 12px">${escapeHtml(whenText(e))}</p>
      ${e.location ? `<p style="margin:0 0 4px">Where: ${escapeHtml(e.location)}</p>` : ""}
      ${e.link ? `<p style="margin:0 0 12px"><a href="${escapeHtml(e.link)}" style="color:${escapeHtml(brand.color)}">Join the meeting</a></p>` : ""}
      ${manage ? `<p style="margin:16px 0 0;font-size:13px;color:#64748b">${change} <a href="${escapeHtml(manage)}" style="color:#64748b">Manage your booking</a></p>` : ""}
      <p style="margin:16px 0 0;font-size:13px;color:#64748b">${escapeHtml(brand.name)}</p></div>`;
    await sendMail({
      to: e.guestEmail, subject: `${head}: ${whenText(e)}`, text: lines.join("\n"), html,
      // A reminder has nothing new for their calendar
      ...(kind === "reminder" ? {} : { attachments: [{ filename: "invite.ics", content: Buffer.from(inviteIcs(e, kind === "cancelled" ? "CANCEL" : "REQUEST", brand.name)), contentType: `text/calendar; method=${kind === "cancelled" ? "CANCEL" : "REQUEST"}; charset=utf-8` }] }),
    });
  } catch (err) { console.warn("[calendar] guest email:", err instanceof Error ? err.message : err); }
}

/** Tell the team about an event they're on: invited, moved or cancelled */
export function tellTeam(e: CalEvent, kind: "invite" | "moved" | "cancelled", by: PublicUser, only?: string[]) {
  const to = (only ?? [e.ownerId, ...e.attendees.map((a) => a.userId)]).filter((id) => id !== by.id);
  if (!to.length) return;
  const title = kind === "invite" ? `${by.name} invited you: ${e.title}` : kind === "moved" ? `Moved: ${e.title}` : `Cancelled: ${e.title}`;
  void notify(to, { kind: "calendar", title, body: whenText(e), url: kind === "cancelled" ? "/calendar" : `/calendar?event=${e.id}` });
}

// ── background job: reminders ────────────────────────────────────────────────

let lastPrune = 0;
/** Every minute: a reminder for each event starting within its reminder time (each occurrence once) */
export async function runCalendarReminders(now = Date.now()) {
  const from = istDate(now - 864e5), to = istDate(now + 2 * 864e5);
  for (const e of events.upcoming(from, to)) {
    for (const o of occurrences(e, from, to)) {
      const start = e.allDay ? Date.parse(o.startDay + "T09:00:00+05:30") : Date.parse(o.start);
      const due = start - (e.remindMins ?? 0) * 60000;
      if (now < due || now > start + 5 * 60000 || events.reminded(e.id, o.key)) continue;
      events.markReminded(e.id, o.key);
      const to = [e.ownerId, ...e.attendees.filter((a) => a.response !== "no").map((a) => a.userId)];
      const mins = Math.max(0, Math.round((start - now) / 60000));
      void notify(to, { kind: "calendar", title: e.title, body: e.allDay ? "Today" : mins <= 1 ? "Starting now" : `Starts in ${mins >= 60 ? `${Math.round(mins / 60)} hour${Math.round(mins / 60) === 1 ? "" : "s"}` : `${mins} minutes`}${e.location ? ` · ${e.location}` : ""}`, url: `/calendar?event=${e.id}` });
    }
  }
  // Customers' reminder emails (each booking once; again if it moves)
  if (isMailConfigured()) for (const e of events.guestReminders(istDate(now), istDate(now + 3 * 864e5))) {
    const start = Date.parse(e.startAt);
    if (now < start - e.guestRemindMins! * 60000 || now >= start || events.reminded(e.id, GUEST_REMINDER)) continue;
    events.markReminded(e.id, GUEST_REMINDER);
    await emailGuest(e, "reminder");
  }
  if (now - lastPrune > 864e5) { lastPrune = now; events.pruneReminders(new Date(now - 30 * 864e5).toISOString()); }
}

/** Booking page details from a request */
export function cleanBooking(b: Record<string, unknown>, cur: BookingType | null, u: PublicUser): { error: string } | { value: Omit<BookingType, "id" | "createdBy" | "createdAt" | "updatedAt"> } {
  const name = str(b.name, 100) ?? cur?.name ?? "";
  if (!name) return { error: "Give the booking page a name, like “Free consultation”" };
  const rawSlug = typeof b.slug === "string" && b.slug.trim() ? b.slug : cur?.slug ?? "";
  const slug = rawSlug ? rawSlug.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) : bookingTypes.freeSlug(name, cur?.id);
  if (slug.length < 2) return { error: "The web address needs at least 2 letters or numbers" };
  if (bookingTypes.slugTaken(slug, cur?.id)) return { error: `The address “${slug}” is already used by another booking page` };
  const n = (k: string, def: number, min: number, max: number) => { const x = b[k] === undefined ? (cur?.[k as keyof BookingType] as number | undefined) ?? def : Math.round(Number(b[k])); return Number.isFinite(x) ? Math.max(min, Math.min(max, x)) : def; };
  const people = new Set(calPeople().map((p) => p.id));
  let hosts = Array.isArray(b.hosts) ? [...new Set(b.hosts.map(String))].filter((h) => people.has(h)) : cur?.hosts ?? [u.id];
  // Members run booking pages for themselves only
  if (calRole(u) !== "manager") hosts = [u.id];
  if (!hosts.length) return { error: "Pick who takes these meetings" };
  const link = b.link !== undefined ? url(b.link) : cur?.link ?? null;
  if (b.link && !link) return { error: "The meeting link should start with https://" };
  return {
    value: {
      slug, name, hosts, link,
      description: b.description !== undefined ? str(b.description, 2000) || null : cur?.description ?? null,
      location: b.location !== undefined ? str(b.location, 300) || null : cur?.location ?? null,
      duration: n("duration", 30, 5, 480), step: n("step", 30, 5, 240), buffer: n("buffer", 0, 0, 240),
      minNoticeMins: n("minNoticeMins", 240, 0, 30 * 1440), maxDays: n("maxDays", 30, 1, 365),
      color: typeof b.color === "string" && COLOR.test(b.color) ? b.color : cur?.color ?? "#2563eb",
      askPhone: b.askPhone !== undefined ? !!b.askPhone : cur?.askPhone ?? true,
      makeLead: b.makeLead !== undefined ? !!b.makeLead : cur?.makeLead ?? true,
      // Pages made before customer reminders existed keep them off until someone picks a time
      guestRemindMins: b.guestRemindMins !== undefined ? (GUEST_REMINDERS.includes(Number(b.guestRemindMins)) ? Number(b.guestRemindMins) : null) : cur ? cur.guestRemindMins : 1440,
      questions: b.questions !== undefined ? cleanQuestions(b.questions) : cur?.questions ?? [],
      active: b.active !== undefined ? !!b.active : cur?.active ?? true,
    },
  };
}
export const canManageBooking = (u: PublicUser, t: BookingType) => calRole(u) === "manager" || (t.hosts.length === 1 && t.hosts[0] === u.id);
