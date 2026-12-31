import { mock, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "was-")), "t.db");
process.env.UPLOAD_DIR = path.dirname(process.env.DB_PATH);
process.env.BROADCAST_GAP_MS = "1";
process.env.LICENCE_PRIVATE_KEY = crypto.generateKeyPairSync("ed25519").privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
mock.method(crypto, "verify", () => true); // stand in for the licence check, in this process only

const BTN = { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Yes" }, { type: "QUICK_REPLY", text: "No" }] };
const wa = { sent: [] as { to: string; name: string; id: string; params: string[] }[], down: false };
const graph = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (b) => (raw += b)).on("end", () => {
    res.setHeader("Content-Type", "application/json");
    if (req.method === "GET") return res.end(JSON.stringify({ data: ["one", "two", "three", "bill"].map((name, i) => ({ id: String(i), name, language: "en", status: "APPROVED", category: "MARKETING", components: [{ type: "BODY", text: "Hi {{1}}" }, BTN] })) }));
    const b = JSON.parse(raw);
    if (b.type !== "template") return res.end(JSON.stringify({ messages: [{ id: `auto-${Math.random()}` }] }));
    if (wa.down) { res.statusCode = 400; return res.end(JSON.stringify({ error: { message: "Template paused" } })); }
    const m = { to: b.to, name: b.template.name, id: `wamid.s${wa.sent.length + 1}`, params: b.template.components[0].parameters.map((p: { text: string }) => p.text) };
    wa.sent.push(m);
    res.end(JSON.stringify({ messages: [{ id: m.id }] }));
  });
});
test.after(() => { graph.close(); graph.closeAllConnections(); });

async function world() {
  if (!graph.listening) await new Promise<void>((r) => graph.listen(0, "127.0.0.1", r));
  process.env.META_GRAPH_BASE = `http://127.0.0.1:${(graph.address() as { port: number }).port}`;
  const { default: db, getDb } = await import("../lib/db");
  (await import("../lib/invoice-db")).listInvoices();
  db.settings.set("modules.enabled", JSON.stringify(["crm", "invoice", "whatsapp"]));
  for (const [k, v] of [["wa.phoneNumberId", "1"], ["wa.accessToken", "t"], ["wa.wabaId", "2"], ["wa.marketing", JSON.stringify({ quiet: false })]]) db.settings.set(k, v);
  const d = getDb(), q = await import("../lib/wa-sequences"), m = await import("../lib/wa-marketing");
  const make = (o: object) => { const v = q.cleanWaSequence({ name: "S", trigger: { type: "manual" }, active: true, ...o }, null, m.cleanTemplate); assert.ok("value" in v, "error" in v ? v.error : ""); return q.waSequences.create(v.value, "u"); };
  /** Time passes: whatever anyone is waiting for is due */
  const later = async () => { d.prepare("UPDATE WaEnrollment SET nextAt = '2020-01-01T00:00:00.000Z' WHERE status = 'active'").run(); await q.runWaSequences(); await q.runWaSequences(); };
  const on = (id: string, phone: string) => d.prepare("SELECT * FROM WaEnrollment WHERE sequenceId = ? AND phone = ? ORDER BY rowid DESC").get(id, phone) as import("../lib/wa-sequences").WaEnrollment;
  return { db, d, q, m, make, later, on, c: await import("../lib/wa-consent"), hook: (await import("../lib/wa-webhook")).processWhatsAppPayload, stage: (d.prepare("SELECT id FROM Stage WHERE type = 'open' LIMIT 1").get() as { id: string }).id };
}
const step = (id: string, name = id, o: object = {}) => ({ id, wait: 0, unit: "days", template: { name, language: "en", params: ["{{first_name}}"] }, ...o });
const value = (v: object) => ({ entry: [{ changes: [{ field: "messages", value: v }] }] });
let n = 0;
const says = (from: string, m: object) => value({ contacts: [{ wa_id: from, profile: { name: "X" } }], messages: [{ from, id: `in.s${++n}`, timestamp: "1", ...m }] });
const taps = (from: string, text: string, id: string) => says(from, { type: "button", button: { text }, context: { id } });
const to = (phone: string) => wa.sent.filter((x) => x.to === phone).map((x) => x.name);
const lastTo = (phone: string) => wa.sent.filter((x) => x.to === phone).at(-1)!.id;

test("a new lead is welcomed, waits, gets the next message, and a reply stops the rest", async () => {
  const { db, d, q, m, make, later, on, hook, stage } = await world();
  const old = db.lead.create({ name: "Old", phone: "9811100000", stageId: stage, source: "x" } as never);
  d.prepare("UPDATE Lead SET createdAt = '2020-01-01T00:00:00.000Z' WHERE id = ?").run(old.id);
  const s = make({ trigger: { type: "lead_created" }, steps: [step("a", "one"), step("b", "two", { wait: 2 }), step("c", "three", { wait: 1 })] });
  d.prepare("UPDATE WaSequence SET watermark = '2021-01-01T00:00:00.000Z' WHERE id = ?").run(s.id);
  const asha = db.lead.create({ name: "Asha Rao", phone: "98111 00001", stageId: stage, source: "x" } as never);
  db.lead.create({ name: "No phone", phone: "12", stageId: stage, source: "x" } as never);
  d.prepare("UPDATE Lead SET isDemo = 1 WHERE phone NOT LIKE '%98111%' AND name <> 'No phone'").run();
  await q.runWaSequences(); await q.runWaSequences();
  assert.deepEqual(wa.sent.map((x) => [x.to, x.name, x.params]), [["919811100001", "one", ["Asha"]]], "only the new lead, once");
  const e = on(s.id, "919811100001"), wait = Date.parse(e.nextAt!) - Date.now();
  assert.ok(e.stepId === "b" && wait > 1.99 * 864e5 && wait <= 2 * 864e5);
  // A message added in front of the one they wait for doesn't make them miss it
  const cur = q.waSequences.get(s.id)!;
  q.waSequences.update(cur, { ...cur, steps: [cur.steps[0], { ...cur.steps[2], id: "new" }, ...cur.steps.slice(1)] });
  await later();
  assert.deepEqual(to("919811100001"), ["one", "two"]);
  await hook(says("919811100001", { type: "text", text: { body: "Tell me more" } }));
  assert.deepEqual([on(s.id, "919811100001").status, on(s.id, "919811100001").reason], ["stopped", "replied"]);
  await later();
  assert.equal(to("919811100001").length, 2);
  const st = m.statsOf({ id: s.id, total: 0 });
  assert.deepEqual([st.sent, st.replied], [2, 2]);
  assert.ok(!m.broadcasts.all().some((b) => b.id === s.id) && !m.broadcasts.get(s.id), "not a broadcast");
  q.waSequences.remove(s.id);
  assert.equal(d.prepare("SELECT COUNT(*) AS n FROM WaEnrollment").get()!["n" as never], 0);
  assert.ok(asha.id);
});

test("buttons send another message, move people on or stop; quiet hours let answers through", async () => {
  const { db, d, q, make, on, hook, later } = await world();
  const other = make({ name: "Other", steps: [step("o", "bill")] });
  const s = make({ steps: [step("a", "one", { end: true, buttons: [{ text: "Yes", do: "goto", to: "y" }, { text: "No", do: "stop" }] }), step("y", "two", { end: true, buttons: [{ text: "Yes", do: "sequence", to: other.id }] }), step("z", "three")] });
  const p = "919822200001", p2 = "919822200002";
  assert.ok(q.waEnrollments.start(s, { phone: p, name: "Bala" }, true)); assert.ok(q.waEnrollments.start(s, { phone: p2 }, true));
  assert.equal(q.waEnrollments.start(s, { phone: p }, true), false, "already on it");
  await q.runWaSequences();
  assert.equal(wa.sent.at(-1)!.params[0], "there");
  assert.equal(on(s.id, p).status, "done", "nothing follows by itself");
  const first = lastTo(p);
  const t = new Date(Date.now() + 330 * 60_000).toISOString().slice(11, 13), h = (k: number) => `${String((Number(t) + k + 24) % 24).padStart(2, "0")}:00`;
  db.settings.set("wa.marketing", JSON.stringify({ quiet: true, quietFrom: h(-1), quietTo: h(2) }));
  const night = "919822200003"; q.waEnrollments.start(s, { phone: night }, true);
  await hook(taps(p, "yes", first)); await q.runWaSequences();
  assert.deepEqual([to(p), to(night)], [["one", "two"], []]);
  db.settings.set("wa.marketing", JSON.stringify({ quiet: false }));
  await hook(taps(p, "Yes", first)); await later();
  assert.deepEqual(to(p), ["one", "two"], "a second tap doesn't send it again");
  await hook(taps(p, "Yes", lastTo(p))); await q.runWaSequences(); await q.runWaSequences();
  assert.deepEqual(to(p), ["one", "two", "bill"]);
  await hook(taps(p2, "No", lastTo(p2))); await later();
  assert.deepEqual(to(p2), ["one"]);
  // A button in a broadcast starts one
  const b = make({ trigger: { type: "button", value: "interested" }, steps: [step("i", "three")] }), id = "wamid.bc1", p4 = "919822200004";
  d.prepare("INSERT INTO Broadcast (id, name, template, audience, status, createdAt) VALUES ('bc', 'B', '{}', '{}', 'done', 'x')").run();
  d.prepare("INSERT INTO BroadcastRecipient (id, broadcastId, name, phone, status, waMessageId, sentAt) VALUES ('r', 'bc', 'Dev', ?, 'read', ?, ?)").run(p4, id, new Date().toISOString());
  await hook(taps(p4, "Interested", id)); await q.runWaSequences(); await q.runWaSequences();
  assert.deepEqual(to(p4), ["three"]); assert.equal(on(b.id, p4).name, "Dev");
});

test("opt-outs, missing opt-ins and paid invoices stop it", async () => {
  const { d, q, make, on, later, c, hook } = await world();
  const p = "919833300001", s = make({ steps: [step("a", "one"), step("b", "two", { wait: 1 })] });
  q.waEnrollments.start(s, { phone: p }, true); await q.runWaSequences();
  await hook(says(p, { type: "text", text: { body: "STOP" } }));
  for (let i = 0; i < 200 && !c.isOptedOut(p); i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(on(s.id, p).reason, "opted out");
  assert.equal(q.waEnrollments.start(s, { phone: p }, true), false);
  const yes = make({ optedInOnly: true, trigger: { type: "opted_in" }, steps: [step("a", "three")] }), p2 = "919833300002", p3 = "919833300003";
  d.prepare("UPDATE WaSequence SET watermark = '2020-01-01T00:00:00.000Z' WHERE id = ?").run(yes.id);
  q.waEnrollments.start(yes, { phone: p2 }, true); c.setConsent(p3, "in", { source: "team" });
  await new Promise((r) => setTimeout(r, 5)); await later();
  assert.equal(on(yes.id, p2).reason, "no opt-in"); assert.deepEqual([to(p2), to(p3)], [[], ["three"]]);

  // An overdue invoice, reminded once and then paid
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10), before = new Date(Date.parse(today) - 864e5).toISOString().slice(0, 10), p4 = "919833300004";
  const known: Record<string, unknown> = { id: "inv9", type: "invoice", number: "INV-9", status: "sent", total: 100000, paid: 0, customerName: "Esha", customerPhone: p4, dueDate: before, createdAt: before, updatedAt: before, publicToken: "tok" };
  const need = (d.prepare("PRAGMA table_info(Invoice)").all() as { name: string; type: string; notnull: number; dflt_value: unknown }[]).filter((x) => x.name in known || (x.notnull && x.dflt_value == null));
  d.pragma("foreign_keys = OFF");
  d.prepare(`INSERT INTO Invoice (${need.map((x) => x.name).join(",")}) VALUES (${need.map(() => "?").join(",")})`).run(...need.map((x) => known[x.name] ?? (x.type === "INTEGER" || x.type === "REAL" ? 0 : "")));
  d.pragma("foreign_keys = ON");
  const tpl = { name: "bill", language: "en", params: ["{{first_name}}: {{invoice_number}} {{amount_due}}"] };
  const o = make({ trigger: { type: "invoice_overdue" }, steps: [step("a", "bill", { template: tpl }), step("b", "bill", { wait: 5, template: tpl })] });
  d.prepare("UPDATE WaSequence SET watermark = ? WHERE id = ?").run(`${before}T00:00:00.000Z`, o.id);
  await q.runWaSequences();
  assert.deepEqual(wa.sent.at(-1)!.params, ["Esha: INV-9 ₹1,000"]);
  d.prepare("UPDATE Invoice SET paid = total, status = 'paid' WHERE id = 'inv9'").run();
  await later();
  assert.equal(to(p4).length, 1); assert.equal(on(o.id, p4).reason, "paid");
});

test("refused messages switch it off and can be tried again; Meta's charges are added up", async () => {
  const { d, q, m, make, on, hook } = await world();
  const s = make({ steps: [step("a", "one"), step("b", "two", { wait: 3 })] }), nums = Array.from({ length: 7 }, (_, i) => `91984440000${i}`);
  for (const phone of nums) q.waEnrollments.start(s, { phone }, true);
  wa.down = true; await q.runWaSequences(); wa.down = false;
  const off = q.waSequences.get(s.id)!;
  assert.equal(off.active, false); assert.match(off.note!, /5 messages.*Template paused/);
  assert.deepEqual([q.waSequences.people(s.id).failed, q.waSequences.people(s.id).active], [5, 2], "the rest wait");
  assert.equal(q.waSequences.update(off, { ...off, active: true }).note, null);
  assert.equal(q.waEnrollments.retry(s.id), 5);
  await q.runWaSequences();
  assert.ok(nums.every((p) => to(p).join() === "one" && on(s.id, p).stepId === "b"));

  const tick = (p: string, pricing?: object) => hook(value({ statuses: [{ id: lastTo(p), status: "delivered", ...(pricing ? { pricing } : {}) }] }));
  const paid = { billable: true, pricing_model: "PMP", type: "regular", category: "marketing" };
  await tick(nums[0], paid); await tick(nums[0], paid); await tick(nums[1], { ...paid, category: "utility" }); await tick(nums[2], { ...paid, type: "free_entry_point", billable: false }); await tick(nums[3], { ...paid, category: "authentication" }); await tick(nums[4]);
  const cost = m.statsOf({ id: s.id, total: 0 }).cost;
  assert.deepEqual([Math.round(cost.rupees * 1e4), cost.charged, cost.unknown], [9781, 3, 1]);
  const { costOf, WA_DEFAULTS } = await import("../lib/wa-marketing-rules");
  assert.equal(costOf("971501234567", "marketing", true, WA_DEFAULTS.rates), null, "another country has another price");
  assert.equal(d.prepare("SELECT COUNT(*) AS n FROM BroadcastRecipient WHERE status = 'queued'").get()!["n" as never], 0);
});

test("switching on needs everything filled in; a draft doesn't", async () => {
  const { q, m } = await world();
  const err = (o: object) => { const v = q.cleanWaSequence({ name: "S", trigger: { type: "manual" }, active: true, steps: [step("a", "one")], ...o }, "me", m.cleanTemplate); return "error" in v ? v.error : null; };
  assert.equal(err({}), null);
  assert.match(err({ trigger: { type: "lead_stage" } })!, /stage/);
  assert.equal(err({ trigger: { type: "lead_stage" }, active: false }), null);
  assert.match(err({ steps: [step("a", "")] })!, /Message 1: pick an approved/);
  assert.match(err({ steps: [step("a", "one", { buttons: [{ text: "Yes", do: "goto", to: "gone" }] })] })!, /what “Yes” sends/);
  assert.match(err({ steps: [step("a", "one", { buttons: [{ text: "Yes", do: "sequence", to: "me" }] })] })!, /what “Yes” starts/);
  assert.match(err({ steps: [] })!, /at least one/);
});
