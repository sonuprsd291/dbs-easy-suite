import { test, before, after, mock } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { simpleParser } from "mailparser";
import { NextRequest } from "next/server";
import { addDays, istInstant, todayIst, weekday } from "../lib/calendar-time";
import { cleanTrack, trackFrom } from "../lib/booking-track";

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "booking-")), "t.db");
process.env.APP_URL = "https://suite.example.com";
// A fresh install has no licence, so every app is locked. Stand in for the signature check, in this process only
process.env.LICENCE_PRIVATE_KEY = crypto.generateKeyPairSync("ed25519").privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
mock.method(crypto, "verify", () => true);

/* eslint-disable @typescript-eslint/no-explicit-any */
let db: any, api: typeof import("../lib/calendar-api"), cal: typeof import("../lib/calendar-db"), host: any, other: any, sink: net.Server;
const mails: string[] = [];
/** A working day (Mon–Sat) at least `n` days off */
const workday = (n: number) => { let d = addDays(todayIst(), n); if (weekday(d) === 0) d = addDays(d, 1); return d; };
const at = (d: string, hm: string) => new Date(istInstant(d, hm)).toISOString();
const guest = (name: string) => ({ name, email: `${name.toLowerCase()}@example.org`, phone: null, notes: null });

before(async () => {
  sink = net.createServer((s) => {
    let data = false, buf = "";
    s.write("220 sink\r\n");
    s.on("data", (d) => {
      buf += d;
      for (;;) {
        const end = data ? "\r\n.\r\n" : "\r\n", i = buf.indexOf(end);
        if (i < 0) return;
        const line = buf.slice(0, i); buf = buf.slice(i + end.length);
        if (data) { mails.push(line); data = false; s.write("250 ok\r\n"); }
        else if (/^DATA/i.test(line)) { data = true; s.write("354 go\r\n"); }
        else if (/^QUIT/i.test(line)) { s.write("221 bye\r\n"); s.end(); }
        else s.write("250 ok\r\n");
      }
    });
  });
  await new Promise<void>((r) => sink.listen(0, "127.0.0.1", r));
  process.env.SMTP_HOST = "127.0.0.1"; process.env.SMTP_PORT = String((sink.address() as net.AddressInfo).port); process.env.SMTP_FROM = "suite@example.com";
  db = (await import("../lib/db")).default;
  db.settings.set("modules.enabled", JSON.stringify(["crm", "calendar"]));
  api = await import("../lib/calendar-api"); cal = await import("../lib/calendar-db");
  host = db.user.create({ name: "Hema Host", email: "hema@example.com", passwordHash: "x", role: "admin" });
  other = db.user.create({ name: "Omar Other", email: "omar@example.com", passwordHash: "x", role: "admin" });
});
after(() => { sink.close(); });
const page = (name: string, hosts: string[], more = {}) => cal.bookingTypes.save({ name, slug: cal.bookingTypes.freeSlug(name), hosts, minNoticeMins: 0, ...more }, host.id);

test("two customers booking the same time at once: one gets it, or each gets their own host", async () => {
  const time = at(workday(3), "11:00");
  const one = await Promise.all(["Asha", "Bala", "Chitra"].map((n) => api.book(page("Solo", [host.id]), time, guest(n))));
  assert.equal(one.filter((r) => "event" in r).length, 1);
  const pair = page("Pair", [host.id, other.id]), later = at(workday(3), "15:00");
  const two = await Promise.all(["Dev", "Esha", "Farid"].map((n) => api.book(pair, later, guest(n))));
  assert.deepEqual(two.flatMap((r) => ("event" in r ? [r.event.ownerId] : [])).sort(), [host.id, other.id].sort());
});

test("a booking's lead keeps its campaign and goes to the person taking the meeting", async () => {
  db.settings.set("assign.mode", "fixed"); db.settings.set("assign.fixed", host.id);
  const track = cleanTrack({ utm_source: "google", utm_campaign: "Monsoon", gclid: "abc", stage: "won", name: "Evil", landing_page: "javascript:alert(1)" });
  assert.deepEqual(track, { utm_source: "google", utm_campaign: "Monsoon", gclid: "abc" });
  const r = await api.book(page("Demo", [other.id]), at(workday(4), "10:30"), guest("Gita"), { track });
  assert.ok("event" in r && r.event.leadId && r.event.contactId);
  const lead = db.lead.findById(r.event.leadId);
  assert.deepEqual([lead.name, lead.source, lead.utmCampaign, lead.gclid, lead.assignedTo, lead.formName], ["Gita", "google", "Monsoon", "abc", other.id, "Booking: Demo"]);
});

test("tracking: tags on the link win over the remembered campaign", () => {
  const cookies = `_crm_lt=${encodeURIComponent(JSON.stringify({ utm_source: "meta", landing_page: "https://shop.example/a", ts: 1 }))}; _fbp=fb.1.2.3`;
  assert.deepEqual(trackFrom("https://s.example/b/demo", cookies, "https://shop.example/a"), { utm_source: "meta", landing_page: "https://shop.example/a", referrer: "https://shop.example/a", fbp: "fb.1.2.3" });
  assert.deepEqual(trackFrom("https://s.example/b/demo?utm_source=google", cookies, ""), { utm_source: "google", landing_page: "https://s.example/b/demo?utm_source=google", fbp: "fb.1.2.3" });
});

test("a customer moves their booking from its private link", async () => {
  const route = await import("../app/api/pub-book/x/[token]/route");
  const day = workday(6), t = page("Visit", [host.id], { duration: 60, buffer: 0 });
  const r = await api.book(t, at(day, "12:00"), guest("Hari"));
  assert.ok("event" in r);
  const busy = await api.book(t, at(day, "15:00"), guest("Indu"));
  assert.ok("event" in busy);
  const ctx = { params: Promise.resolve({ token: r.event.guestToken! }) }, url = "https://suite.example.com/api/pub-book/x/t";
  const post = (body: object) => route.POST(new NextRequest(url, { method: "POST", body: JSON.stringify(body) }), ctx);
  assert.equal((await post({ action: "reschedule", at: at(day, "15:00") })).status, 409); // someone else's
  assert.equal((await post({ action: "reschedule", at: at(day, "03:00") })).status, 409); // outside working hours
  assert.equal((await post({ action: "reschedule", at: "soon" })).status, 400);
  assert.equal((await post({ action: "reschedule", at: at(day, "12:30") })).status, 200); // overlaps only itself
  const ev = cal.events.get(r.event.id)!;
  assert.deepEqual([ev.startAt, ev.endAt, ev.ownerId], [at(day, "12:30"), at(day, "13:30"), host.id]);
  assert.ok(db.leadNote.list(ev.leadId).some((n: any) => /moved “Visit: Hari”/.test(n.body)));
  // Switched off, or cancelled: it stays where it is
  cal.bookingTypes.save({ ...t, active: false }, host.id, t.id);
  assert.equal((await post({ action: "reschedule", at: at(day, "17:00") })).status, 400);
  assert.equal((await post({ action: "cancel" })).status, 200);
  cal.bookingTypes.save({ ...t, active: true }, host.id, t.id);
  assert.equal((await post({ action: "reschedule", at: at(day, "17:00") })).status, 400);
});

test("customers get one reminder, and another if the meeting moves", async () => {
  const t = page("Call", [other.id]), day = workday(9), start = Date.parse(at(day, "11:30"));
  assert.equal(t.guestRemindMins, 1440);
  const r = await api.book(t, at(day, "11:30"), guest("Jaya"));
  assert.ok("event" in r);
  let last = "";
  const count = async () => {
    const all = await Promise.all(mails.map((m) => simpleParser(m)));
    const mine = all.filter((m) => /^Reminder:/.test(m.subject ?? "") && JSON.stringify(m.to).includes("jaya@example.org"));
    last = mine.at(-1)?.text ?? "";
    return mine.length;
  };
  await api.runCalendarReminders(start - 25 * 36e5); assert.equal(await count(), 0);
  await api.runCalendarReminders(start - 23 * 36e5); await api.runCalendarReminders(start - 22 * 36e5);
  assert.equal(await count(), 1);
  assert.match(last, new RegExp(`Need to change or cancel\\? https://suite\\.example\\.com/b/x/${r.event.guestToken}`));
  assert.ok("event" in await api.reschedule(r.event.id, at(day, "16:00")));
  await api.runCalendarReminders(Date.parse(at(day, "16:00")) - 36e5);
  assert.equal(await count(), 2);
  cal.events.update(r.event.id, { startAt: at(day, "17:00"), endAt: at(day, "17:30"), status: "cancelled" });
  await api.runCalendarReminders(Date.parse(at(day, "17:00")) - 36e5);
  assert.equal(await count(), 2); // cancelled
});

test("no reminder right after the confirmation, or from a page with reminders off", async () => {
  const soon = cal.events.create({ title: "Soon", startAt: new Date(Date.now() + 36e5).toISOString(), endAt: new Date(Date.now() + 72e5).toISOString(), ownerId: host.id, guestEmail: "soon@example.org", guestRemindMins: 1440 }, [], null);
  assert.ok(cal.events.reminded(soon.id, cal.GUEST_REMINDER));
  const off = page("Quiet", [host.id], { guestRemindMins: null });
  assert.equal(cal.bookingTypes.get(off.id)!.guestRemindMins, null);
  const c = api.cleanBooking({ name: "Quiet still" }, cal.bookingTypes.get(off.id), db.user.findById(host.id));
  assert.ok("value" in c && c.value.guestRemindMins === null); // other edits don't switch it on
});

test("a page's own questions: checked, kept on the booking, and filling the lead's matching field", async () => {
  const admin = db.user.findById(host.id);
  const c = api.cleanBooking({ name: "Quote", minNoticeMins: 0, questions: [{ label: "Budget", kind: "choice", options: ["Low", "High", "High"], required: true }, { label: "Site details", kind: "long" }, { label: " " }, { label: "Only one", kind: "choice", options: ["x"] }] }, null, admin);
  assert.ok("value" in c);
  assert.deepEqual(c.value.questions.map((q) => [q.id, q.kind, q.options.length]), [["q1", "choice", 2], ["q2", "long", 0], ["q3", "text", 0]]);
  const t = cal.bookingTypes.save(c.value, host.id);
  assert.deepEqual(cal.bookingTypes.get(t.id)!.questions, c.value.questions);
  assert.match((api.cleanAnswers(t, {}) as { error: string }).error, /Budget/);
  assert.match((api.cleanAnswers(t, { q1: "Free" }) as { error: string }).error, /pick/);
  const a = api.cleanAnswers(t, { q1: "High", q2: " Two floors ", q9: "junk" });
  assert.ok("answers" in a);
  db.customField.create({ key: "budget", label: "Budget", type: "text" });
  const r = await api.book(t, at(workday(12), "10:30"), { ...guest("Kiran"), answers: a.answers });
  assert.ok("event" in r);
  assert.deepEqual(cal.events.get(r.event.id)!.guestAnswers, [{ q: "Budget", a: "High" }, { q: "Site details", a: "Two floors" }]);
  assert.equal(JSON.parse(db.lead.findById(r.event.leadId).custom).budget, "High");
});

test("bookings list: who sees what, and marking attended or no-show", async () => {
  const mk = (ownerId: string, hours: number, more = {}) => cal.events.create({ title: "Demo: Lata", startAt: new Date(Date.now() + hours * 36e5).toISOString(), endAt: new Date(Date.now() + (hours + 0.5) * 36e5).toISOString(), ownerId, bookingTypeId: "gone", guestName: "Lata", ...more }, [], null);
  const past = mk(host.id, -5), ahead = mk(other.id, 5);
  cal.events.create({ title: "Not a booking", startAt: past.startAt, endAt: past.endAt, ownerId: host.id }, [], null);
  const ids = (who: string[] | null, w: "upcoming" | "past" | "cancelled") => cal.events.bookings(who, w).map((e) => e.id);
  assert.deepEqual(ids([host.id], "past"), [past.id]);
  assert.ok(ids([other.id], "upcoming").includes(ahead.id) && !ids([host.id], "upcoming").includes(ahead.id) && ids(null, "upcoming").includes(ahead.id));
  const me = db.user.findById(host.id);
  assert.ok("error" in api.setOutcome(ahead, "attended", me)); // hasn't happened
  const r = api.setOutcome(past, "no_show", me);
  assert.ok("event" in r && r.event.outcome === "no_show");
  assert.equal(cal.events.update(past.id, { title: "Renamed" })!.outcome, "no_show");
  assert.equal(cal.events.update(past.id, { startAt: ahead.startAt, endAt: ahead.endAt })!.outcome, null); // a new time starts over
  cal.events.update(ahead.id, { status: "cancelled" });
  assert.ok(ids([other.id], "cancelled").includes(ahead.id) && !ids([other.id], "upcoming").includes(ahead.id));
});

test("inside a website, the campaign that book.js passes on is used", () => {
  const u = "https://s.example/b/demo?embed=1&utm_source=google&landing_page=https%3A%2F%2Fshop.example%2F&fbp=fb.1";
  assert.deepEqual(trackFrom(u, "", "https://shop.example/"), { utm_source: "google", landing_page: "https://shop.example/", fbp: "fb.1", referrer: "https://shop.example/" });
});
