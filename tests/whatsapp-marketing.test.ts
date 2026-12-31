import { mock, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "wam-")), "t.db");
process.env.UPLOAD_DIR = path.dirname(process.env.DB_PATH);
process.env.BROADCAST_GAP_MS = "1";
process.env.LICENCE_PRIVATE_KEY = crypto.generateKeyPairSync("ed25519").privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
mock.method(crypto, "verify", () => true); // stand in for the licence check, in this process only

/** WhatsApp's API: keeps what it was asked to send, and refuses while `down` */
const wa = { sent: [] as { to: string; id: string; params: string[] }[], down: false };
const graph = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (b) => (raw += b)).on("end", () => {
    res.setHeader("Content-Type", "application/json");
    if (req.method === "GET") return res.end(JSON.stringify({ data: [{ id: "1", name: "offer", language: "en", status: "APPROVED", category: "MARKETING", components: [{ type: "BODY", text: "Hi {{1}}" }] }] }));
    const b = JSON.parse(raw);
    if (b.type !== "template") return res.end(JSON.stringify({ messages: [{ id: `auto-${Math.random()}` }] }));
    if (wa.down) { res.statusCode = 400; return res.end(JSON.stringify({ error: { message: "Payment problem" } })); }
    const m = { to: b.to, id: `wamid.${wa.sent.length + 1}`, params: (b.template.components?.[0]?.parameters ?? []).map((p: { text: string }) => p.text) };
    wa.sent.push(m);
    res.end(JSON.stringify({ messages: [{ id: m.id }] }));
  });
});
const until = async (ok: () => boolean, what: string) => { for (let i = 0; i < 400; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail(what); };

async function world() {
  if (!graph.listening) await new Promise<void>((r) => graph.listen(0, "127.0.0.1", r));
  process.env.META_GRAPH_BASE = `http://127.0.0.1:${(graph.address() as { port: number }).port}`;
  const { default: db, getDb } = await import("../lib/db");
  (await import("../lib/invoice-db")).listInvoices();
  db.settings.set("modules.enabled", JSON.stringify(["crm", "invoice", "whatsapp"]));
  for (const [k, v] of [["wa.phoneNumberId", "1"], ["wa.accessToken", "t"], ["wa.wabaId", "2"], ["wa.marketing", JSON.stringify({ quiet: false })]]) db.settings.set(k, v);
  return { db, d: getDb(), m: await import("../lib/wa-marketing"), c: await import("../lib/wa-consent"), hook: (await import("../lib/wa-webhook")).processWhatsAppPayload };
}
test.after(() => { graph.close(); graph.closeAllConnections(); });

const T = { name: "offer", language: "en", params: ["{{first_name}}"] };
const value = (v: object) => ({ entry: [{ changes: [{ field: "messages", value: v }] }] });
const tick = (id: string, status: string, code?: number) => value({ statuses: [{ id, status, ...(code ? { errors: [{ code }] } : {}) }] });
let n = 0;
const says = (from: string, m: object) => value({ contacts: [{ wa_id: from, profile: { name: "X" } }], messages: [{ from, id: `in.${++n}`, timestamp: "1", ...m }] });

test("quiet hours can run past midnight", async () => {
  const { quietNow, cleanWaSettings } = await import("../lib/wa-marketing-rules");
  const s = cleanWaSettings({ quietFrom: "21:00", quietTo: "09:00" }), ist = (t: string) => Date.parse(`2026-12-31T${t}:00+05:30`);
  assert.deepEqual(["20:59", "21:00", "03:00", "08:59", "09:00"].map((t) => quietNow(s, ist(t))), [false, true, true, true, false]);
  assert.equal(quietNow({ ...s, quiet: false }, ist("03:00")), false);
  assert.deepEqual(cleanWaSettings({ quietFrom: "25:00", maxPerWeek: -3 }), { quiet: true, quietFrom: "21:00", quietTo: "09:00", maxPerWeek: 0, rates: { marketing: 0.8631, utility: 0.115, service: 0.115 } });
});

test("a broadcast end to end: segment, opt-outs, ticks, a button, STOP and a sale", async () => {
  const { db, d, m, c, hook } = await world();
  const { segments, segmentInUse } = await import("../lib/marketing/segments");
  const stages = d.prepare("SELECT id, type FROM Stage").all() as { id: string; type: string }[];
  const open = stages.find((s) => s.type === "open")!.id;
  const old = new Date(Date.now() - 40 * 864e5).toISOString();
  const lead = (name: string, phone: string, source = "meta") => { const l = db.lead.create({ name, phone, stageId: open, source } as never); d.prepare("UPDATE Lead SET createdAt = ? WHERE id = ?").run(old, l.id); return l; };
  const asha = lead("Asha Rao", "98765 00001"); lead("Asha again", "+919876500001"); lead("Bala", "9876500002"); lead("+919876500003", "9876500003"); lead("Dev", "9876500004"); lead("Web", "9876500005", "website"); lead("Bad", "12345");
  d.prepare("UPDATE Lead SET isDemo = 1 WHERE phone NOT LIKE '%98765%' AND name <> 'Bad'").run();
  c.setConsent("919876500004", "out", { source: "import", note: "asked on a call" });
  assert.equal(d.prepare("SELECT COUNT(*) AS n FROM Conversation").get()!["n" as never], 0, "an opt-out record doesn't make an empty chat");

  const seg = segments.save({ name: "Meta", rules: { match: "all", rules: [{ field: "source", op: "in", value: ["meta"] }] } });
  const b = m.broadcasts.create({ name: "Diwali", template: T, audience: m.cleanWaAudience({ segmentIds: [seg.id] }), userId: "u" });
  const r = m.reachOf(b.audience);
  assert.deepEqual(r.recipients.map((x) => x.phone).sort(), ["919876500001", "919876500002", "919876500003"], "one per number, no opt-outs");
  assert.equal(r.skipped.optedOut, 1);
  assert.equal(m.reachOf(m.cleanWaAudience({ everyone: true, excludeIds: [seg.id] })).recipients.length, 1);
  assert.equal(m.reachOf(m.cleanWaAudience(null)).recipients.length, 0, "nothing picked is nobody, not everybody");
  assert.match(m.notReady(m.broadcasts.create({ name: "x", userId: "u" }))!, /template/);

  // On its time; a segment it needs can't be deleted meanwhile
  m.broadcasts.move(b.id, ["draft"], "scheduled", { scheduledAt: new Date(Date.now() + 60_000).toISOString() });
  assert.equal(segmentInUse(seg.id), "Diwali");
  m.runWaMarketing();
  assert.equal(m.broadcasts.get(b.id)!.status, "scheduled");
  m.runWaMarketing(Date.now() + 61_000); m.runWaMarketing(Date.now() + 61_000);
  await until(() => m.broadcasts.get(b.id)!.status === "done", "it finishes");
  assert.deepEqual(wa.sent.map((x) => x.to).sort(), ["919876500001", "919876500002", "919876500003"], "each once");
  assert.deepEqual(wa.sent.find((x) => x.to.endsWith("3"))!.params, ["there"], "a lead named by its number");
  assert.equal(m.start(b.id, ["draft", "scheduled"]).hasOwnProperty("error"), true, "can't go twice");
  const id = (last: string) => wa.sent.find((x) => x.to.endsWith(last))!.id;

  // Asha reads it and taps a button; Bala replies STOP; the third stopped offers inside WhatsApp
  await hook(tick(id("1"), "read")); await hook(tick(id("1"), "delivered"));
  await hook(says("919876500001", { type: "button", button: { text: "Interested" }, context: { id: id("1") } }));
  await hook(tick(id("2"), "read"));
  await hook(says("919876500002", { type: "text", text: { body: "Stop!" } }));
  await hook(tick(id("3"), "failed", 131050));
  await until(() => c.isOptedOut("919876500002"), "STOP is recorded");
  const s = m.statsOf(m.broadcasts.get(b.id)!);
  assert.deepEqual([s.read, s.replied, s.optedOut, s.failed, s.buttons], [2, 1, 1, 1, [{ text: "Interested", people: 1 }]]);
  assert.match(m.recipientsOf(b.id, "failed")[0].error!, /stopped marketing/);
  assert.equal(c.isOptedOut("919876500003"), true);
  assert.deepEqual(c.consentCounts(), { in: 0, out: 3 });
  await hook(says("919876500002", { type: "text", text: { body: "START" } }));
  await until(() => !c.isOptedOut("919876500002"), "START brings them back");
  assert.equal(c.listConsent("in", "bala").rows[0].source, "reply");
  await hook({ entry: [{ changes: [{ field: "user_preferences", value: { user_preferences: [{ wa_id: "919876500002", category: "marketing_messages", value: "stop" }] } }] }] });
  assert.equal(c.isOptedOut("919876500002"), true, "WhatsApp's own Stop button");

  // The sale goes to the broadcast Asha acted on
  const invoiceId = "inv1", now = new Date(Date.now() + 1000).toISOString();
  const cols = (d.prepare("PRAGMA table_info(Invoice)").all() as { name: string; type: string; notnull: number; dflt_value: unknown; pk: number }[]);
  const known: Record<string, unknown> = { id: invoiceId, type: "invoice", status: "paid", paid: 150000, customerPhone: "+91 98765 00001", createdAt: now, updatedAt: now };
  const need = cols.filter((x) => x.name in known || (x.notnull && x.dflt_value == null));
  d.pragma("foreign_keys = OFF");
  d.prepare(`INSERT INTO Invoice (${need.map((x) => x.name).join(",")}) VALUES (${need.map(() => "?").join(",")})`).run(...need.map((x) => known[x.name] ?? (x.type === "INTEGER" || x.type === "REAL" ? 0 : "")));
  d.prepare("INSERT INTO InvoicePayment (id, invoiceId, amount, tds, paidOn, createdAt) VALUES ('p1', ?, 150000, 0, ?, ?)").run(invoiceId, now.slice(0, 10), now);
  db.lead.update(asha.id, { stageId: stages.find((x) => x.type === "won")!.id, value: 1500 });
  const res = m.waResults(true).get(b.id)!;
  assert.deepEqual([res.sales, res.revenue, res.won, res.wonValue, res.leads], [1, 1500, 1, 1500, 0]);

  // Follow-ups and activity filters
  const to = (follow: object) => m.reachOf(m.cleanWaAudience({ follow: { id: b.id, ...follow } })).recipients.map((x) => x.phone);
  assert.deepEqual(to({ group: "button", button: "Interested" }), ["919876500001"]);
  assert.deepEqual(to({ group: "read" }), [], "Bala opted out since");
  const replied = segments.save({ name: "R", rules: { match: "all", rules: [{ field: "wa_replied", op: "within", value: 7 }] } });
  assert.equal(m.reachOf(m.cleanWaAudience({ segmentIds: [replied.id] })).recipients.length, 1);
  assert.equal(m.reachOf(m.cleanWaAudience({ everyone: true, optedInOnly: true })).recipients.length, 0);
  c.setConsent("919876500005", "in", { source: "team", note: "form" });
  assert.equal(m.reachOf(m.cleanWaAudience({ everyone: true, optedInOnly: true })).recipients.length, 1);
  // One a week: Asha had hers
  db.settings.set("wa.marketing", JSON.stringify({ quiet: false, maxPerWeek: 1 }));
  assert.equal(m.reachOf(m.cleanWaAudience({ everyone: true })).skipped.tooMany, 1);
});

test("a broadcast that keeps failing pauses, quiet hours hold it, and a late one asks first", async () => {
  const { db, d, m } = await world();
  const { isOptedOut } = await import("../lib/wa-consent");
  const stage = (d.prepare("SELECT id FROM Stage LIMIT 1").get() as { id: string }).id;
  for (let i = 0; i < 15; i++) db.lead.create({ name: `P${i}`, phone: `90000000${10 + i}`, stageId: stage, source: "bulk" } as never);
  const all = m.cleanWaAudience({ everyone: true }), make = (name: string) => m.broadcasts.create({ name, template: T, audience: all, userId: "u" });
  const a = make("A"); wa.down = true;
  assert.ok("queued" in m.start(a.id, ["draft"]));
  await until(() => m.broadcasts.get(a.id)!.status === "paused", "it pauses");
  assert.match(m.broadcasts.get(a.id)!.note!, /10 messages.*Payment problem/);
  const waiting = m.statsOf(a).queued;
  assert.ok(waiting > 0);
  // Quiet hours all day: resumed, but nothing goes; then someone opts out while it waits
  wa.down = false;
  const day = new Date(Date.now() + 330 * 60_000).toISOString().slice(11, 16), h = (n: number) => `${String((Number(day.slice(0, 2)) + n + 24) % 24).padStart(2, "0")}:00`;
  db.settings.set("wa.marketing", JSON.stringify({ quiet: true, quietFrom: h(-1), quietTo: h(2) }));
  const before = wa.sent.length;
  m.broadcasts.move(a.id, ["paused"], "sending"); m.runWaMarketing();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(wa.sent.length, before);
  const q = (d.prepare("SELECT phone FROM BroadcastRecipient WHERE broadcastId = ? AND status = 'queued'").get(a.id) as { phone: string }).phone;
  (await import("../lib/wa-consent")).setConsent(q, "out", { source: "team" });
  db.settings.set("wa.marketing", JSON.stringify({ quiet: false }));
  m.runWaMarketing();
  await until(() => m.broadcasts.get(a.id)!.status === "done", "it carries on");
  assert.equal(wa.sent.length, before + waiting - 1); assert.ok(isOptedOut(q));
  assert.equal(m.statsOf(a).skipped, 1);
  // Seven hours late: the suite was off
  const l = make("Late");
  m.broadcasts.move(l.id, ["draft"], "scheduled", { scheduledAt: new Date(Date.now() - 7 * 3600e3).toISOString() });
  m.runWaMarketing();
  assert.equal(m.broadcasts.get(l.id)!.status, "draft"); assert.match(m.broadcasts.get(l.id)!.note!, /wasn't sent/);
});

test("the CRM's own list leaves out drafts and scheduled broadcasts from the app", async () => {
  await world();
  const { listBroadcasts } = await import("../lib/broadcast");
  assert.ok(listBroadcasts().every((b) => ["sending", "done", "cancelled"].includes(b.status)));
  const { userHasApp, apiApp } = await import("../lib/apps");
  assert.equal(userHasApp({ role: "user", apps: null }, "whatsapp"), false, "an admin gives this app out");
  assert.equal(apiApp("/api/wa/broadcasts"), "whatsapp"); assert.equal(apiApp("/api/whatsapp/send"), "crm");
});

test("the overview adds up one period, credits what came in it, and hides what someone may not see", async () => {
  const { db, d, m } = await world();
  const { overview, totals } = await import("../lib/wa-overview");
  const now = Date.now(), at = (days: number) => new Date(now - days * 864e5).toISOString();
  d.prepare("DELETE FROM BroadcastRecipient").run(); d.prepare("DELETE FROM Broadcast").run();
  const b = m.broadcasts.create({ name: "Offer", template: T, audience: m.cleanWaAudience(null), userId: "u" });
  d.prepare("UPDATE Broadcast SET status = 'done', startedAt = ? WHERE id = ?").run(at(40), b.id);
  const add = (id: string, phone: string, status: string, sent: number, o: { read?: number; reply?: number; cost?: number | null; out?: boolean } = {}) =>
    d.prepare("INSERT INTO BroadcastRecipient (id, broadcastId, phone, status, sentAt, readAt, repliedAt, optedOutAt, charged, cost) VALUES (?,?,?,?,?,?,?,?,?,?)").run(id, b.id, phone, status, at(sent), o.read == null ? null : at(o.read), o.reply == null ? null : at(o.reply), o.out ? at(sent) : null, o.cost === undefined ? null : 1, o.cost ?? null);
  add("r1", "919811100001", "read", 40, { read: 39, reply: 20 }); // sent before the 30 days, answered inside them
  add("r2", "919811100002", "read", 5, { read: 5, cost: 0.86 }); add("r3", "919811100003", "delivered", 4, { cost: null }); add("r4", "919811100004", "failed", 3); add("r5", "919811100005", "sent", 2, { out: true });
  assert.deepEqual(totals(now - 30 * 864e5, now), { sent: 3, read: 1, replied: 0, failed: 1, optedOut: 1, cost: { rupees: 0.86, charged: 2, unknown: 1 } });
  const stage = (d.prepare("SELECT id FROM Stage WHERE type = 'open' LIMIT 1").get() as { id: string }).id;
  for (const [phone, days] of [["9811100001", 10], ["9811100002", 1], ["9811100003", 1]] as const) { const l = db.lead.create({ name: phone, phone, stageId: stage, source: "x" } as never); d.prepare("UPDATE Lead SET createdAt = ? WHERE id = ?").run(at(days), l.id); }
  const admin = { id: "a", role: "admin", apps: null } as never, only = { id: "x", role: "user", apps: JSON.stringify(["whatsapp"]) } as never;
  const o = overview(admin, 30, now);
  assert.deepEqual([o.results.leads, o.before.sent, o.best.map((x) => x.name), o.latest[0].sent], [2, 1, ["Offer"], 4]);
  assert.equal(overview(admin, 7, now).results.leads, 1, "only the lead that came in this week");
  const x = overview(only, 30, now);
  assert.deepEqual([x.results.leads, x.results.revenue, x.best], [null, null, []]);
  // The same numbers in detail, with an automated message beside the broadcast
  const { analytics } = await import("../lib/wa-analytics"), w = await import("../lib/wa-sequences");
  const v = w.cleanWaSequence({ name: "Welcome", trigger: { type: "manual" }, steps: [{ id: "s1", template: { ...T, name: "hello" } }] }, null, m.cleanTemplate);
  assert.ok("value" in v);
  const s = w.waSequences.create(v.value, "u");
  d.prepare("INSERT INTO BroadcastRecipient (id, broadcastId, stepId, phone, status, sentAt, readAt, repliedAt, charged, cost) VALUES ('r6', ?, 's1', '919811100006', 'read', ?, ?, ?, 1, 0.5)").run(s.id, at(3), at(3), at(3));
  const l6 = db.lead.create({ name: "Six", phone: "9811100006", stageId: stage, source: "x" } as never); d.prepare("UPDATE Lead SET createdAt = ? WHERE id = ?").run(at(1), l6.id);
  d.prepare("UPDATE BroadcastRecipient SET error = 'Not on WhatsApp' WHERE id = 'r4'").run();
  const y = analytics(admin, 30, now), row = (r: (typeof y.by.message)[number]) => [r.name, r.sent, r.results.leads, r.perLead];
  assert.deepEqual(y.by.message.map(row), [["Offer", 3, 2, null], ["Welcome", 1, 1, 0.5]], "no cost per lead while a charge isn't known");
  assert.deepEqual(y.by.template.map((r) => r.name), [T.name, "hello"]); assert.ok(y.by.audience.some((r) => r.name === "Automated messages"));
  assert.deepEqual([y.total.sent, y.total.delivered, y.total.read, y.total.failed], [4, 3, 2, 1]); assert.deepEqual(y.failures, [{ reason: "Not on WhatsApp", n: 1 }]);
  assert.equal(y.trend.length, 30); assert.equal(analytics(admin, 90, now).trend.length, 13);
  for (const days of [7, 30, 90]) { const z = analytics(admin, days, now); assert.equal(z.trend.reduce((n, t) => n + t.sent, 0), z.total.sent, "the chart adds up to the total"); }
  assert.equal(overview(admin, 30, now).now.sent, y.total.sent, "both pages agree");
  assert.equal(analytics(only, 30, now).total.perLead, null);
  m.broadcasts.move(b.id, ["done"], "paused", { note: "Payment problem" });
  assert.deepEqual(overview(admin, 30, now).alerts.map((a) => [a.bad, a.text]), [[true, "Offer: Payment problem"]]);
});

test("Meta's own warnings: blocked, wrong currency for India, low quality", async () => {
  const { readHealth } = await import("../lib/wa-health");
  const number = { display_phone_number: "+91 98765 00000", quality_rating: "GREEN" }, ids = (r: Parameters<typeof readHealth>[0]) => readHealth(r).alerts.map((a) => a.id);
  assert.deepEqual(ids({ number, account: { currency: "INR", country: "IN", health_status: { can_send_message: "AVAILABLE" } } }), []);
  assert.deepEqual(ids({ number, account: { currency: "USD" } }), ["currency"], "an Indian number when Meta doesn't name the country");
  assert.deepEqual(ids({ number, account: { currency: "USD", country: "US" } }), []);
  assert.deepEqual(ids({ number: { ...number, quality_rating: "RED" }, account: null }), ["quality"]);
  assert.equal(readHealth({ number, account: null }).partial, true);
  const h = readHealth({ number, account: { currency: "INR", health_status: { can_send_message: "BLOCKED", entities: [{ can_send_message: "BLOCKED", errors: [{ error_description: "No payment method", possible_solution: "Add one." }] }] } } });
  assert.equal(h.alerts[0].text, "Meta is blocking messages from this account. No payment method. Add one.");
});

test("one broadcast's graphs: reads and replies build up, hours are India time, failures are grouped", async () => {
  const { d, m } = await world();
  const { broadcastReport } = await import("../lib/wa-broadcast-report");
  const make = (name: string) => { const b = m.broadcasts.create({ name, template: T, audience: m.cleanWaAudience({ everyone: true }), userId: "u" }); d.prepare("UPDATE Broadcast SET status = 'done' WHERE id = ?").run(b.id); return b.id; };
  const start = Date.parse("2026-11-20T19:59:00Z"), at = (min: number | null) => (min == null ? null : new Date(start + min * 60_000).toISOString()); // 1:29 am in India
  let i = 0;
  const person = (id: string, status: string, read: number | null = null, reply: number | null = null, error: string | null = null, charged: number | null = 1) =>
    d.prepare("INSERT INTO BroadcastRecipient (id, broadcastId, phone, status, sentAt, readAt, repliedAt, error, charged) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(`g${++i}`, id, `9190000${10000 + i}`, status, status === "skipped" ? null : at(0), at(read), at(reply), error, charged);

  const one = make("One person");
  person(one, "read", 1, 2);
  const small = broadcastReport(one);
  assert.deepEqual(small.timeline.map((x) => x.label), ["Sent", "5 min", "10 min", "15 min", "20 min", "25 min", "30 min"]);
  assert.deepEqual([small.timeline[0], small.timeline[1], small.timeline[6]].map((x) => [x.read, x.replied]), [[0, 0], [1, 1], [1, 1]]);
  assert.deepEqual([small.readMinutes, small.replyMinutes, small.hours[1], small.hours.reduce((a, b) => a + b)], [1, 2, 1, 1]);
  assert.equal(broadcastReport(one, start + 3 * 60_000).timeline.length, 2, "the graph never runs past the present");

  const big = make("Bigger");
  person(big, "read", 10); person(big, "read", 60, 90); person(big, "read", 26 * 60); person(big, "read", 20 * 1440); person(big, "read"); person(big, "delivered", null, 30, null, null); person(big, "sent");
  person(big, "failed", 5, null, "Not on WhatsApp"); person(big, "failed", null, null, "Not on WhatsApp"); person(big, "failed"); person(big, "skipped", null, null, "Opted out");
  const r = broadcastReport(big), end = r.timeline.at(-1)!;
  assert.deepEqual([end.label, end.read, end.replied], ["1d 3h", 3, 2], "a read three weeks later doesn't stretch the graph");
  assert.deepEqual([r.untimed, r.unreported, r.readMinutes, r.replyMinutes], [1, 1, 810, 60]);
  assert.deepEqual(r.missed, [{ reason: "Not on WhatsApp", n: 2 }, { reason: "Opted out", n: 1 }, { reason: "WhatsApp gave no reason", n: 1 }]);
  assert.ok(r.others && r.others.broadcasts >= 1 && r.others.read >= 1);

  const unread = make("Nobody yet");
  person(unread, "delivered");
  assert.deepEqual([broadcastReport(unread).timeline, broadcastReport(unread).readMinutes], [[], null]);
  assert.equal(m.recipientsOf(big, "all", 3).length, 3);
  assert.equal(m.recipientsOf(big, "all", -1).length, 11, "a download has everyone");
});
