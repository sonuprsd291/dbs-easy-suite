import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { customDateBounds, matchesPipelineDate, pipelineDateBounds } from "../lib/pipeline-date-range";
import { presetAutomationValues, WA_TEMPLATE_PRESETS } from "../lib/wa-template-presets";
import { parseInvoiceRecipients } from "../lib/invoice-recipients";
import { cleanConditions, describeConds, leadMatches } from "../lib/automation-fields";
import { okSaveTarget, parseFlow } from "../lib/wa-flow-rules";

// Isolated database for these tests (must be set before lib/db is imported)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-test-"));
process.env.DB_PATH = path.join(dir, "test.db");

/* eslint-disable @typescript-eslint/no-explicit-any */
let parseCsv: any, toCsv: any, csvCell: any, newSecret: any, totpAt: any, verifyTotp: any, canSeeLead: any, canSeeTask: any, db: any, createBackup: any, listBackups: any;
before(async () => {
  ({ parseCsv, toCsv, csvCell } = await import("../lib/csv"));
  ({ newSecret, totpAt, verifyTotp } = await import("../lib/totp"));
  ({ canSeeLead, canSeeTask } = await import("../lib/access"));
  db = (await import("../lib/db")).default;
  ({ createBackup, listBackups } = await import("../lib/backup"));
});

test("csv: quotes, commas, newlines, BOM and semicolons", () => {
  assert.deepEqual(parseCsv('﻿name,note\r\n"Doe, Jane","line1\nline2"\r\nBob,"say ""hi"""'), [["name", "note"], ["Doe, Jane", "line1\nline2"], ["Bob", 'say "hi"']]);
  assert.deepEqual(parseCsv("a;b\n1;2"), [["a", "b"], ["1", "2"]]);
});

test("csv: export neutralises spreadsheet formulas but keeps phone numbers", () => {
  assert.equal(csvCell("=HYPERLINK(\"x\")"), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell("+91 98765 43210"), "+91 98765 43210");
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.ok(toCsv([["a"]]).startsWith("﻿"));
});

test("totp: matches RFC 6238 vector and blocks replay", () => {
  // RFC 6238 test secret "12345678901234567890" in base32
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  assert.equal(totpAt(secret, Math.floor(59 / 30)), "287082");
  const s = newSecret();
  const now = Date.now();
  const code = totpAt(s, Math.floor(now / 30000));
  assert.equal(verifyTotp("u1", s, code, now), true);
  assert.equal(verifyTotp("u1", s, code, now), false, "same code can't be used twice");
  assert.equal(verifyTotp("u2", s, "000000", now), false);
});

test("access: members only see their own leads and tasks", () => {
  const admin = { id: "a", role: "admin" }, me = { id: "m", role: "user" };
  assert.equal(canSeeLead(admin, { assignedTo: null }), true);
  assert.equal(canSeeLead(me, { assignedTo: "m" }), true);
  assert.equal(canSeeLead(me, { assignedTo: "x" }), false);
  assert.equal(canSeeLead(me, { assignedTo: null }), false, "unassigned leads are hidden from members");
  assert.equal(canSeeTask(me, { leadId: null, assigneeId: "m" }), true);
  assert.equal(canSeeTask(me, { leadId: null, assigneeId: "x", createdBy: "x" }), false);
});

test("leads: duplicates, merge, reassign", () => {
  const stage = db.stage.first()!;
  const a = db.lead.create({ name: "Asha", phone: "+91 98765 43210", email: "asha@example.com", stageId: stage.id });
  const b = db.lead.create({ name: "Asha K", phone: "098765-43210", stageId: stage.id, company: "Acme" });
  assert.equal(db.lead.findDuplicates("9876543210", null, a.id).length, 1);
  assert.equal(db.lead.findDuplicates(null, "ASHA@example.com").length, 1);
  assert.equal(db.lead.findDuplicates("12345", null).length, 0, "short numbers never match");
  db.leadNote.add(b.id, null, "hello", "comment");
  db.lead.merge(a.id, b.id);
  assert.equal(db.lead.findById(b.id), null);
  assert.equal(db.lead.findById(a.id)?.company, "Acme", "blank fields are filled from the merged lead");
  assert.ok(db.leadNote.list(a.id).some((n: { body: string }) => n.body === "hello"));
  db.lead.update(a.id, { assignedTo: "u-old" });
  assert.equal(db.lead.reassignAll("u-old", "u-new"), 1);
  assert.equal(db.lead.findById(a.id)?.assignedTo, "u-new");
});

test("backup: creates a restorable copy", async () => {
  const b = await createBackup();
  assert.ok(listBackups().some((x: { name: string }) => x.name === b.name));
  const Database = (await import("better-sqlite3")).default;
  const copy = new Database(path.join(dir, "backups", b.name), { readonly: true });
  assert.ok((copy.prepare("SELECT COUNT(*) AS n FROM Lead").get() as { n: number }).n >= 1);
  copy.close();
});

test("invoice email accepts distinct To, Cc and Bcc recipients", () => {
  assert.deepEqual(parseInvoiceRecipients({
    to: "billing@example.com, office@example.com",
    cc: "BILLING@example.com; manager@example.com\n",
    bcc: "records@example.com",
  }), { recipients: { to: ["billing@example.com", "office@example.com"], cc: ["manager@example.com"], bcc: ["records@example.com"] } });
  assert.deepEqual(parseInvoiceRecipients({ bcc: "records@example.com" }), { recipients: { to: [], cc: [], bcc: ["records@example.com"] } });
});

test("invoice email rejects invalid addresses and too many recipients before sending", () => {
  assert.match(parseInvoiceRecipients({ to: "a@example.com.b@example.com" }).error ?? "", /valid email/);
  assert.match(parseInvoiceRecipients({ to: "ok@example.com", bcc: "Bcc: hidden@example.com" }).error ?? "", /valid email/);
  assert.match(parseInvoiceRecipients({ to: Array.from({ length: 11 }, (_, i) => `a${i}@example.com`).join(",") }).error ?? "", /10 recipients/);
});

test("WhatsApp presets have sequential placeholders, examples and scoped automation mappings", () => {
  for (const item of WA_TEMPLATE_PRESETS) {
    const positions = [...item.body.matchAll(/\{\{(\d+)\}\}/g)].map(match => Number(match[1]));
    assert.deepEqual(positions, item.variables.map((_, index) => index + 1));
    assert.ok(item.variables.every(variable => variable.example && variable.value));
    const approved = { name: item.name, body: item.body, language: "en", status: "APPROVED", vars: positions.length };
    assert.deepEqual(presetAutomationValues(approved, item.scope), item.variables.map(variable => variable.value));
    assert.equal(presetAutomationValues({ ...approved, status: "PENDING" }, item.scope), null);
    assert.equal(presetAutomationValues({ ...approved, body: "Changed " + item.body }, item.scope), null);
    assert.equal(presetAutomationValues(approved, item.scope === "crm" ? "invoice" : "crm"), null);
  }
});

test("custom pipeline dates include both local calendar days", () => {
  const start = new Date(2026, 9, 31).getTime();
  const nextDay = new Date(2026, 10, 2).getTime();
  const bounds = customDateBounds({ from: "2026-10-31", to: "2026-11-01" });
  assert.deepEqual(bounds, { from: start, until: nextDay });
  assert.equal(matchesPipelineDate(new Date(start - 1).toISOString(), bounds), false);
  assert.equal(matchesPipelineDate(new Date(start).toISOString(), bounds), true);
  assert.equal(matchesPipelineDate(new Date(nextDay - 1).toISOString(), bounds), true);
  assert.equal(matchesPipelineDate(new Date(nextDay).toISOString(), bounds), false);
  assert.equal(matchesPipelineDate("invalid", bounds), false);
  assert.deepEqual(customDateBounds({ from: "2026-11-01", to: "2026-11-01" }), {
    from: new Date(2026, 10, 1).getTime(), until: nextDay,
  });
});

test("pipeline dates reject incomplete or invalid ranges and keep preset cutoffs", () => {
  assert.equal(customDateBounds({ from: "", to: "2026-11-23" }), null);
  assert.equal(customDateBounds({ from: "2026-11-24", to: "2026-11-23" }), null);
  assert.equal(customDateBounds({ from: "2025-02-29", to: "2025-03-01" }), null);
  assert.ok(customDateBounds({ from: "2024-02-29", to: "2024-02-29" }));
  const now = new Date(2026, 10, 23, 14);
  assert.deepEqual(pipelineDateBounds("today", undefined, now), { from: new Date(2026, 10, 23).getTime() });
  assert.deepEqual(pipelineDateBounds("7d", undefined, now), { from: now.getTime() - 7 * 86_400_000 });
  assert.equal(pipelineDateBounds("all"), null);
});

test("automation filters: And binds first, Or starts a new group", () => {
  const conds = cleanConditions([
    { field: "notes", op: "contains", value: "white labelling" },
    { field: "notes", op: "not_contains", value: "wedding" },
    { field: "city", op: "is", value: "Pune", join: "or" },
  ])!;
  assert.equal(conds[0].join, undefined);
  assert.equal(conds[2].join, "or");
  assert.equal(leadMatches({ notes: "White Labelling", city: "" }, conds), true);
  assert.equal(leadMatches({ notes: "White labelling, wedding", city: "" }, conds), false);
  assert.equal(leadMatches({ notes: "Wedding", city: "pune" }, conds), true);
  assert.equal(leadMatches({ notes: "", city: "" }, conds), false);
  assert.equal(leadMatches({}, []), true);
  // A leading "or" is ignored; old rules without join stay all-must-match
  assert.equal(cleanConditions([{ field: "city", op: "is", value: "Pune", join: "or" }])![0].join, undefined);
  assert.equal(leadMatches({ notes: "a", city: "x" }, [{ field: "notes", op: "contains", value: "a" }, { field: "city", op: "is", value: "y" }]), false);
  assert.equal(describeConds(conds), "Notes contains any of “white labelling” and Notes contains none of “wedding”, or City is “Pune”");
});

test("industry packs: off by default, need their app, follow the app's access", async () => {
  const { parseEnabled } = await import("../lib/modules");
  const { userHasApp, apiApp } = await import("../lib/apps");
  assert.equal(parseEnabled(null).includes("repair"), false); // no saved choice: apps on, packs off
  assert.equal(parseEnabled(JSON.stringify(["crm", "repair"])).includes("repair"), true);
  assert.equal(parseEnabled(JSON.stringify(["invoice", "repair"])).includes("repair"), false); // CRM off → pack off
  assert.equal(apiApp("/api/repair/jobs"), "repair");
  assert.equal(userHasApp({ role: "user", apps: ["crm"] }, "repair"), true);
  assert.equal(userHasApp({ role: "user", apps: ["invoice"] }, "repair"), false);
});

test("marketing feed: campaign data and money only, never personal details", async () => {
  const { leadFeed, landingPath } = await import("../lib/marketing-feed");
  const stage = db.stage.first()!;
  db.lead.create({
    name: "Feed Person", phone: "+91 90000 11111", email: "feed@example.com", stageId: stage.id, source: "website", value: 25000,
    utmSource: "google", utmMedium: "cpc", utmCampaign: "Brand – Bengaluru", gclid: "abc123", landingPage: "https://x.com/quote?email=feed@example.com#top", referrer: "https://www.google.com/search?q=private",
    extra: JSON.stringify({ ctwa_clid: "c1", ad_id: "998", ad_headline: "Carton water" }),
  });
  const { leads } = leadFeed("2000-01-01", null);
  const f = leads.find((l) => l.utm.campaign === "Brand – Bengaluru")!;
  assert.ok(f);
  assert.equal(f.value, 25000);
  assert.equal(f.clicks.google, true);
  assert.equal(f.clicks.whatsappAd, true);
  assert.equal(f.ad.id, "998");
  assert.equal(f.landingPath, "x.com/quote");
  assert.equal(f.referrerHost, "www.google.com");
  const text = JSON.stringify(leads);
  for (const pii of ["Feed Person", "90000", "feed@example.com", "abc123", "private"]) assert.equal(text.includes(pii), false, pii);
  assert.equal(landingPath("not a url?q=1"), "not a url");
});

test("Marketing Hub key: shown once, stored hashed, replaced by a new one", async () => {
  const { createMarketingKey, marketingKeyMatches, revokeMarketingKey, marketingKeyInfo } = await import("../lib/marketing-feed");
  const k1 = createMarketingKey();
  assert.match(k1, /^dbs_mh_/);
  assert.equal(marketingKeyMatches(k1), true);
  assert.notEqual(db.settings.get("marketing.feedKeyHash"), k1);
  const k2 = createMarketingKey();
  assert.equal(marketingKeyMatches(k1), false);
  assert.equal(marketingKeyMatches(k2), true);
  assert.equal(marketingKeyMatches("dbs_pat_x"), false);
  revokeMarketingKey();
  assert.equal(marketingKeyInfo().exists, false);
  assert.equal(marketingKeyMatches(k2), false);
});

// ── HR salary maths ──────────────────────────────────────────────────────────
import { computePay, professionalTax, judgeDay, leaveDays, metres, DEFAULT_STATUTORY, type DayKind } from "../lib/hr-pay";

const fullMonth = (n: number, k: DayKind = "present") => Array.from({ length: n }, () => k);
const basePay = { gender: "male" as const, month: 11, otMinutes: 0, otEligible: false, otRate: 0, otMultiplier: 1, shiftHours: 9,
  pfOn: true, esiOn: true, ptOn: true, tds: 0, recoveries: [], extras: [], otherDeductions: [], rules: { ...DEFAULT_STATUTORY, ptState: "MH" } };

test("hr: full month pays the full salary with PF on capped basic and no ESI above the limit", () => {
  const r = computePay({ ...basePay, salary: { basic: 20000_00, hra: 8000_00, allowances: [{ name: "Special", amount: 2000_00 }] }, days: fullMonth(30) });
  assert.equal(r.gross, 30000_00);
  assert.equal(r.deductions.find((d) => d.name === "PF")?.amount, 1800_00); // 12% of ₹15,000 cap
  assert.equal(r.employer.find((d) => d.name === "Employer PF")?.amount, 1800_00);
  assert.ok(!r.deductions.some((d) => d.name === "ESI"));
  assert.equal(r.deductions.find((d) => d.name === "Professional tax")?.amount, 200_00);
  assert.equal(r.net, 30000_00 - 1800_00 - 200_00);
});

test("hr: absent days cut pay; ESI applies under ₹21,000; advances never take pay below zero", () => {
  const days = fullMonth(30); days[3] = "absent"; days[4] = "half"; days[5] = "weekoff"; days[6] = "leave";
  const r = computePay({ ...basePay, salary: { basic: 9000_00, hra: 3000_00, allowances: [] }, days, recoveries: [{ id: "a1", label: "Advance recovery", amount: 50000_00 }] });
  assert.equal(r.lopDays, 1.5);
  assert.equal(r.paidDays, 28.5);
  assert.equal(r.gross, 11400_00); // 12,000 × 28.5 / 30
  assert.equal(r.deductions.find((d) => d.name === "ESI")?.amount, 8600); // 0.75% rounded up to the rupee
  assert.equal(r.net, 0);
  assert.equal(r.deductions.find((d) => d.name === "PF")?.amount, 1026_00); // 12% of basic earned (₹8,550)
  assert.equal(r.deductions.find((d) => d.ref === "a1")?.amount, 11400_00 - 8600 - 1026_00 - 200_00);
});

test("hr: professional tax slabs, February and women's exemption", () => {
  assert.equal(professionalTax("MH", 9000_00, 5, "male"), 175_00);
  assert.equal(professionalTax("MH", 30000_00, 2, "male"), 300_00);
  assert.equal(professionalTax("MH", 20000_00, 5, "female"), 0);
  assert.equal(professionalTax("KA", 24000_00, 5, "male"), 0);
  assert.equal(professionalTax("KA", 25000_00, 5, "male"), 200_00);
  assert.equal(professionalTax("none", 90000_00, 5, "male"), 0);
});

test("hr: punches → late, overtime and half days; leave skips days off; distance", () => {
  const sh = { start: "09:30", end: "18:30", grace: 10, halfDayHours: 4 };
  assert.deepEqual(judgeDay(sh, 9 * 60 + 35, null), { late: 0, work: 0, ot: 0, half: false });
  assert.equal(judgeDay(sh, 10 * 60, 19 * 60).late, 20);
  assert.equal(judgeDay(sh, 9 * 60 + 30, 20 * 60 + 30).ot, 120);
  assert.equal(judgeDay(sh, 9 * 60 + 30, 18 * 60 + 50).ot, 0);
  assert.equal(judgeDay(sh, 9 * 60 + 30, 12 * 60).half, true);
  assert.equal(leaveDays("2026-11-27", "2026-12-02", false, (d) => new Date(d + "T00:00:00Z").getUTCDay() === 0), 5);
  assert.equal(leaveDays("2026-11-27", "2026-11-27", true, () => false), 0.5);
  assert.ok(Math.abs(metres({ lat: 19.076, lng: 72.8777 }, { lat: 19.0769, lng: 72.8777 }) - 100) < 3);
});

test("hr: office Wi-Fi addresses compare IPv4 exactly and IPv6 by /64", async () => {
  const { netKey } = await import("../lib/hr-db");
  assert.equal(netKey("49.36.12.7"), "49.36.12.7");
  assert.equal(netKey("::ffff:49.36.12.7"), "49.36.12.7");
  assert.equal(netKey("2401:4900:1c3a:5d10:a1b2:c3d4:e5f6:7788"), "2401:4900:1c3a:5d10::/64");
  assert.equal(netKey("2401:4900:1c3a:5d10::1"), "2401:4900:1c3a:5d10::/64");
  assert.equal(netKey("2401:4900::5"), "2401:4900:0:0::/64");
  assert.equal(netKey("999.1.1.1"), null);
  assert.equal(netKey("local"), null);
});

test("hr: half-day leave pays the half not worked; register totals; leave balance and days off are checked", async () => {
  const { staff, leave, attendance, monthKinds, saveHrSettings, DEFAULT_SETTINGS } = await import("../lib/hr-db");
  const { monthRegister, comingUp } = await import("../lib/hr-views");
  const { checkLeave } = await import("../lib/hr-api");
  saveHrSettings({ ...DEFAULT_SETTINGS, weeklyOff: [0], holidays: [{ date: "2026-10-02", name: "Gandhi Jayanti" }] });
  const e = staff.create({ name: "Asha Rao", track: false, joinedOn: "2025-01-01", dob: "1990-10-05", salary: { basic: 10000_00, hra: 0, allowances: [] } });
  // 5 Oct 2026 (Mon): paid half-day leave and a half day worked → a full paid day; 6 Oct: half-day leave, didn't come → half day
  leave.create({ employeeId: e.id, typeId: "cl", fromDate: "2026-10-05", toDate: "2026-10-05", half: true, reason: null, createdBy: null, status: "approved" });
  leave.create({ employeeId: e.id, typeId: "cl", fromDate: "2026-10-06", toDate: "2026-10-06", half: true, reason: null, createdBy: null, status: "approved" });
  attendance.mark(e.id, "2026-10-05", { status: "half", inTime: "09:30", outTime: "13:00" }, "t");
  attendance.mark(e.id, "2026-10-06", { status: "absent" }, "t");
  attendance.mark(e.id, "2026-10-07", { status: "present", inTime: "10:00" }, "t"); // late, and never punched out
  const k = monthKinds(e, "2026-10");
  assert.equal(k[1], "holiday"); assert.equal(k[3], "weekoff"); assert.equal(k[4], "present"); assert.equal(k[5], "half");
  const row = monthRegister("2026-10").rows.find((r) => r.id === e.id)!;
  assert.equal(row.days.length, 31);
  assert.equal(row.totals.paidDays, 31 - 0.5 - 0); // only the half day on the 6th is unpaid
  assert.deepEqual(row.late, [7]); assert.deepEqual(row.missedOut, [7]);
  // Days off aren't leave; asking for more than is left is refused for themselves, allowed for a manager recording it
  assert.match((checkLeave({ typeId: "cl", fromDate: "2026-10-04", toDate: "2026-10-04" }, e.id) as { error: string }).error, /already off/);
  const long = { typeId: "sl", fromDate: "2026-11-02", toDate: "2026-11-10" }; // 8 working days, 6 a year
  assert.match((checkLeave(long, e.id) as { error: string }).error, /6 days of sick leave left/);
  assert.ok("value" in checkLeave(long, e.id, false));
  assert.ok("value" in checkLeave({ typeId: "lop", fromDate: "2026-11-02", toDate: "2026-11-10" }, e.id));
  // Coming up: her birthday on 5 Oct, from 1 Oct
  assert.ok(comingUp("2026-10-01").some((x) => x.id === e.id && x.kind === "birthday" && x.date === "2026-10-05"));
  assert.ok(comingUp("2026-10-01").some((x) => x.id === e.id && x.kind === "leave" && x.date === "2026-10-05"));
});

test("hr: night shift punches out against the day it started; a punched day marked absent pays no overtime", async () => {
  const { staff, attendance, punchDay, saveHrSettings, DEFAULT_SETTINGS, todayIst } = await import("../lib/hr-db");
  saveHrSettings({ ...DEFAULT_SETTINGS, selfie: false, shifts: [{ id: "night", name: "Night", start: "22:00", end: "06:00", grace: 10, halfDayHours: 4 }] });
  const e = staff.create({ name: "Night Guard", otEligible: true, salary: { basic: 12000_00, hra: 0, allowances: [] } });
  const today = todayIst(), y = new Date(Date.parse(today + "T00:00:00Z") - 864e5).toISOString().slice(0, 10);
  const ist = (d: string, hhmm: string) => new Date(Date.parse(`${d}T${hhmm}:00+05:30`)).toISOString();
  attendance.mark(e.id, y, { status: "present", inTime: "22:00", outTime: null }, "t");
  assert.equal(punchDay(e, undefined, ist(today, "06:20")), y);     // still on last night's shift
  assert.equal(punchDay(e, undefined, ist(today, "13:00")), today); // too long after: a new day
  assert.equal(punchDay(e, undefined, ist(today, "22:05")), today); // tonight's shift
  const day = attendance.mark(e.id, y, { status: "present", inTime: "21:00", outTime: "08:00" }, "t");
  assert.equal(day.workMins, 11 * 60); assert.ok(day.otMins > 0);
  const absent = attendance.mark(e.id, y, { status: "absent" }, "t");
  assert.equal(absent.otMins, 0); assert.equal(absent.workMins, 0);
});

test("WhatsApp: messages WhatsApp holds back are explained, not shown as a bot answer", async () => {
  const { parseContent } = await import("../lib/wa-sync");
  const poll = parseContent({ id: "x", from: "91", timestamp: "1", type: "unsupported", unsupported: { type: "poll_creation" }, errors: [{ code: 131051, title: "Message type unknown" }] });
  assert.equal(poll.type, "text");
  assert.match(poll.text ?? "", /a poll/);
  const moved = parseContent({ id: "y", from: "91", timestamp: "1", type: "unsupported", errors: [{ code: 131060, title: "This message is currently unavailable." }] });
  assert.match(moved.text ?? "", /send it again/);
  assert.match(parseContent({ id: "z", from: "91", timestamp: "1", type: "request_welcome" }).text ?? "", /Opened a chat/);
  assert.match(parseContent({ id: "w", from: "91", timestamp: "1", type: "interactive", interactive: { call_permission_reply: { response: "accept" } } }).text ?? "", /Allowed WhatsApp calls/);
});

test("email quote trimming keeps only what was newly written", async () => {
  const { trimQuotedText } = await import("../lib/email-trim");
  const gmail = "Sounds good, send it over.\n\nOn Thu, 10 Dec 2026 at 16:02, Sonu Prasad <\ncontact@example.com> wrote:\n> Here is the plan\n> Thanks";
  assert.deepEqual(trimQuotedText(gmail), { text: "Sounds good, send it over.", trimmed: true });
  const outlook = "Approved.\n\nRegards\nAmit\n________________________________\nFrom: Sonu <contact@example.com>\nSent: Thursday, December 10, 2026 4:02 PM\nTo: Amit\nSubject: Quote";
  assert.equal(trimQuotedText(outlook).text, "Approved.\n\nRegards\nAmit");
  const desktop = "Yes please.\n\nFrom: Sonu Prasad\nSent: 10 December 2026 16:02\nTo: Amit\n\nOld text";
  assert.equal(trimQuotedText(desktop).text, "Yes please.");
  assert.equal(trimQuotedText("Ok\n-----Original Message-----\nold").text, "Ok");
  assert.equal(trimQuotedText("Merci\n\nLe jeu. 10 déc. 2026 à 16:02, Sonu a écrit :\n> x").text, "Merci");
  // inline replies keep their interleaved quotes
  const inline = "> Can you do Friday?\nYes, Friday works.\n> And the price?\n₹12,000";
  assert.deepEqual(trimQuotedText(inline), { text: inline, trimmed: false });
  // nothing new written (bare forward or quote-only): keep everything
  const bare = "On Thu, 10 Dec 2026, Sonu wrote:\n> hello";
  assert.deepEqual(trimQuotedText(bare), { text: bare, trimmed: false });
  assert.equal(trimQuotedText("Fwd below\n---------- Forwarded message ---------\nFrom: X").trimmed, false);
  // a body that merely mentions a sender isn't cut
  assert.equal(trimQuotedText("From: the warehouse team, all is ready.\nThanks").trimmed, false);
  assert.equal(trimQuotedText(null).text, "");
});

test("calendar: repeats land on the right IST days and skip removed ones", async () => {
  const { occurrences, span } = await import("../lib/calendar-time");
  // 11:30 pm – 12:30 am IST from Mon 7 Dec 2026 (6 pm UTC): starts Monday in India, runs into Tuesday
  const t = { startAt: "2026-12-07T18:00:00.000Z", endAt: "2026-12-07T19:00:00.000Z", allDay: false, repeat: "weekly" as const, repeatUntil: null, exdates: ["2026-12-14T18:00:00.000Z"] };
  assert.deepEqual(span(t), { startDay: "2026-12-07", endDay: "2026-12-08" });
  assert.deepEqual(occurrences(t, "2026-12-01", "2026-12-31").map((o) => o.startDay), ["2026-12-07", "2026-12-21", "2026-12-28"]);
  // Ending exactly at midnight stays on its own day
  assert.equal(span({ ...t, endAt: "2026-12-07T18:30:00.000Z" }).endDay, "2026-12-07");
  // Jumps ahead without walking every day; a far-off day also gets the night before, which runs into it
  const daily = { ...t, repeat: "daily" as const, exdates: [] };
  assert.deepEqual(occurrences(daily, "2030-01-01", "2030-01-01").map((o) => o.start), ["2029-12-31T18:00:00.000Z", "2030-01-01T18:00:00.000Z"]);
  // Weekdays skip Sat/Sun; monthly on the 31st skips short months; until stops it
  const wk = occurrences({ startAt: "2026-12-11", endAt: "2026-12-11", allDay: true, repeat: "weekdays", repeatUntil: null, exdates: [] }, "2026-12-11", "2026-12-15");
  assert.deepEqual(wk.map((o) => o.startDay), ["2026-12-11", "2026-12-14", "2026-12-15"]);
  const mo = occurrences({ startAt: "2027-01-31", endAt: "2027-01-31", allDay: true, repeat: "monthly", repeatUntil: "2027-05-31", exdates: [] }, "2027-01-01", "2027-12-31");
  assert.deepEqual(mo.map((o) => o.startDay), ["2027-01-31", "2027-03-31", "2027-05-31"]);
  // A two-day all-day event shows on a day it overlaps even when it started before the range
  assert.equal(occurrences({ startAt: "2027-02-01", endAt: "2027-02-02", allDay: true, repeat: "none", repeatUntil: null, exdates: [] }, "2027-02-02", "2027-02-02").length, 1);
});

test("calendar: free slots respect working hours, notice, buffers and busy times", async () => {
  const { freeSlots, istInstant, DEFAULT_HOURS, cleanHours } = await import("../lib/calendar-time");
  const now = istInstant("2026-12-14", "08:00"); // Monday 8 am IST
  const rules = { duration: 60, step: 30, buffer: 15, minNoticeMins: 120, maxDays: 30 };
  const busy = [{ start: istInstant("2026-12-14", "13:00"), end: istInstant("2026-12-14", "14:00") }];
  const at = (ms: number) => new Date(ms + 330 * 60000).toISOString().slice(11, 16);
  const slots = freeSlots("2026-12-14", DEFAULT_HOURS, busy, rules, now).map(at);
  // From 10:00 (2 h notice), last start 17:30 (ends 18:30), nothing touching 12:45–14:15
  assert.equal(slots[0], "10:00");
  assert.equal(slots.at(-1), "17:30");
  assert.ok(!slots.includes("12:00") && !slots.includes("13:30") && slots.includes("11:30") && slots.includes("14:30"));
  assert.deepEqual(freeSlots("2026-12-13", DEFAULT_HOURS, [], rules, now), []); // Sunday off
  assert.deepEqual(freeSlots("2027-02-01", DEFAULT_HOURS, [], rules, now), []); // past the booking window
  assert.equal(cleanHours({ days: [[], [{ start: "10:00", end: "09:00" }], [], [], [], [], []] })?.days[1].length, 0);
  assert.equal(cleanHours({ days: [] }), null);
});

test("calendar: events, guests, range queries and booking pages", async () => {
  const { events, bookingTypes } = await import("../lib/calendar-db");
  const owner = db.user.create({ name: "Cal Owner", email: "cal-owner@test.local", passwordHash: "x", role: "admin" });
  const guest = db.user.create({ name: "Cal Guest", email: "cal-guest@test.local", passwordHash: "x", role: "user" });
  const e = events.create({ title: "Site visit", startAt: "2026-12-15T05:00:00.000Z", endAt: "2026-12-15T06:00:00.000Z", ownerId: owner.id }, [guest.id, owner.id], owner.id, { guestToken: true });
  assert.equal(e.startDay, "2026-12-15");
  assert.deepEqual(e.attendees.map((a: any) => a.userId), [guest.id]); // the owner is never their own guest
  assert.ok(e.guestToken && events.byToken(e.guestToken)?.id === e.id);
  assert.equal(events.inRange([guest.id], "2026-12-15", "2026-12-15").length, 1);
  assert.equal(events.inRange([guest.id], "2026-12-16", "2026-12-20").length, 0);
  events.respond(e.id, guest.id, "yes");
  // Moving it asks again
  const moved = events.update(e.id, { startAt: "2026-12-16T05:00:00.000Z", endAt: "2026-12-16T06:00:00.000Z" })!;
  assert.equal(moved.startDay, "2026-12-16");
  assert.equal(moved.attendees[0].response, "pending");
  const t = bookingTypes.save({ name: "Free consultation", slug: bookingTypes.freeSlug("Free consultation"), hosts: [owner.id] }, owner.id);
  assert.equal(t.slug, "free-consultation");
  assert.equal(bookingTypes.freeSlug("Free consultation"), "free-consultation-2");
  assert.equal(bookingTypes.bySlug("free-consultation")?.duration, 30);
  events.remove(e.id);
  assert.equal(events.get(e.id), null);
});

test("outgoing email HTML is cleaned but keeps its design", async () => {
  const { cleanOutgoingHtml, htmlHasContent, plainToHtml } = await import("../lib/email-html");
  const doc = `<!doctype html><html><head><title>x</title><style>.btn{color:red}</style><script>alert(1)</script></head><body onload="x()"><table width="600"><tr><td><h1>Sale</h1><a href="javascript:alert(1)">bad</a> <a href="https://shop.example/a?b=1&amp;c=2" onclick='steal()'>Shop</a><img src="https://cdn.example/a.png" onerror=boom><iframe src="https://evil.example"></iframe><form action="https://evil.example"><input name="p"></form></td></tr></table></body></html>`;
  const out = cleanOutgoingHtml(doc);
  for (const kept of ["<style>.btn{color:red}</style>", '<table width="600">', "<h1>Sale</h1>", 'href="https://shop.example/a?b=1&amp;c=2"', 'src="https://cdn.example/a.png"']) assert.ok(out.includes(kept), `keeps ${kept}: ${out}`);
  for (const gone of ["<script", "alert(1)", "onload", "onclick", "onerror", "<iframe", "<form", "<input", "<html", "<body", "<title"]) assert.ok(!out.includes(gone), `drops ${gone}: ${out}`);
  assert.ok(out.includes('href="#"'));
  assert.equal(cleanOutgoingHtml('<p>Hi <b>there</b></p>'), "<p>Hi <b>there</b></p>");
  assert.ok(cleanOutgoingHtml('<img src="data:image/png;base64,AAA">').includes("data:image/png"));
  assert.ok(!cleanOutgoingHtml('<a href="data:text/html,<script>">x</a>').includes("data:text"));
  assert.equal(htmlHasContent("<p><br></p>"), false);
  assert.equal(htmlHasContent("<p>Hi</p>"), true);
  assert.equal(htmlHasContent('<img src="x">'), true);
  assert.equal(plainToHtml("Hi <you>\n\nSee https://a.example"), '<p>Hi &lt;you&gt;</p><p>See <a href="https://a.example">https://a.example</a></p>');
});

test("ai knowledge: saved, sent along with the prompt, over-long text refused, contacts hidden", async () => {
  const k = await import("../lib/ai-knowledge");
  assert.equal(k.aboutBusiness(), "");
  assert.equal(k.saveKnowledge(k.cleanKnowledge({ products: " Steel bottles ₹250 ", junk: "x" })), null);
  assert.deepEqual(k.getKnowledge().products, "Steel bottles ₹250");
  assert.match(k.aboutBusiness(), /Steel bottles ₹250/);
  assert.ok(!k.aboutBusiness().includes("Policies"));
  assert.match(k.saveKnowledge(k.cleanKnowledge({ about: "x".repeat(2001) }))!, /too long/);
  assert.match(k.aboutBusiness(), /Steel bottles/);
  assert.equal(k.withoutContacts("Call +91 98765 43210 or a.b@shop.in, price 12500"), "Call [number] or [email], price 12500");
  assert.equal(typeof k.ownData(), "string");
  k.saveKnowledge(k.cleanKnowledge({}));
  assert.equal(k.aboutBusiness(), "");
});

test("security: lead.update only sets known columns, file ids never leave the upload folder", async () => {
  const { safeFileId } = await import("../lib/db");
  const stage = db.stage.first()!;
  const lead = db.lead.create({ name: "Guard", stageId: stage.id });
  // A crafted key (e.g. from a planted WhatsApp flow) is dropped instead of becoming SQL
  const after = db.lead.update(lead.id, { "notes = (SELECT 1), name": "x", company: "Safe Co" } as never);
  assert.equal(after.company, "Safe Co");
  assert.equal(after.name, "Guard");
  // A repeat enquiry fills in the country too
  assert.equal((db.lead.update(lead.id, { country: "India" } as never) as { country?: string }).country, "India");
  assert.equal(safeFileId("clxyz123abc"), "clxyz123abc");
  assert.equal(safeFileId("../.session-secret"), "_invalid_");
  assert.equal(safeFileId("a/b"), "_invalid_");
  assert.ok(!db.leadAttachment.filePath("../.session-secret").includes(".."));
});

test("security: WhatsApp flow steps may only save into known lead fields", () => {
  assert.equal(okSaveTarget("zip"), true);
  assert.equal(okSaveTarget("custom:budget"), true);
  assert.equal(okSaveTarget("notes = (SELECT 1), name"), false);
  const cfg = parseFlow(JSON.stringify({ steps: [
    { id: "a", ask: "PIN?", save: "zip", kind: "text" },
    { id: "b", ask: "Evil?", save: "stageId = 'won', name", kind: "text" },
  ] }));
  assert.deepEqual(cfg.steps.map((s: { id: string }) => s.id), ["a"]);
});

// ── one window per app ───────────────────────────────────────────────────────
import { kindOf, otherWindow } from "@/lib/app-window";
import { appScope, suiteScope } from "@/lib/pwa-scope";

test("links to another app leave the window; shared pages and the same app don't", () => {
  const u = (p: string) => new URL(p, "https://x.test");
  assert.equal(kindOf("/apps"), "home");
  assert.equal(kindOf("/contacts"), null);
  assert.equal(otherWindow(u("/invoicing/invoices/new?leadId=1"), "crm"), "invoice");
  assert.equal(otherWindow(u("/crm/leads/1"), "home"), "crm");
  assert.equal(otherWindow(u("/apps"), "hr"), "home");
  assert.equal(otherWindow(u("/crm/tasks"), "crm"), null);
  assert.equal(otherWindow(u("/contacts"), "crm"), null);
  assert.equal(otherWindow(u("/api/leads/export"), "home"), null);
  assert.equal(otherWindow(u("/crm/tasks"), null), null);
});

test("an installed app owns only its own pages, so the others can be installed too", () => {
  const pc = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36";
  const android = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36";
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
  const crm = { prefixes: ["/crm"] };
  assert.equal(appScope(crm, pc), "/crm");
  assert.equal(appScope(crm, android), "/crm");
  assert.equal(appScope(crm, iphone), "/");
  assert.equal(suiteScope(pc, 9).scope, "/apps");
  assert.equal(suiteScope(pc, 1).scope, "/");
  assert.equal(suiteScope(android, 9).scope, "/");
  assert.equal(suiteScope(iphone, 9).scope, "/");
});

test("every app has its own browser tab icon", async () => {
  const { APPS, tabIcon } = await import("../lib/apps");
  const files = APPS.map((a) => path.join(process.cwd(), "public", tabIcon(a.id).split("?")[0]));
  const pictures = files.map((f) => fs.readFileSync(f).toString("base64"));
  assert.equal(new Set(pictures).size, APPS.length);
  for (const a of APPS) assert.ok(fs.readFileSync(path.join(process.cwd(), "app", a.prefixes[0].slice(1), "layout.tsx"), "utf8").includes(`tabIcon("${a.id}")`), a.id);
});
