import { mock, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "jny-")), "t.db");
process.env.UPLOAD_DIR = path.dirname(process.env.DB_PATH);
process.env.LICENCE_PRIVATE_KEY = crypto.generateKeyPairSync("ed25519").privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
mock.method(crypto, "verify", () => true); // stand in for the licence check, in this process only

let n = 0;
async function world() {
  const { default: db, getDb } = await import("../lib/db");
  const e = await import("../lib/email-db"), w = await import("../lib/wa-sequences"), j = await import("../lib/marketing/journeys"), { cleanTemplate } = await import("../lib/wa-marketing");
  (await import("../lib/invoice-db")).listInvoices(); e.edb();
  db.settings.set("modules.enabled", JSON.stringify(["crm", "invoice", "email", "whatsapp"]));
  const d = getDb(), stage = (d.prepare("SELECT id FROM Stage WHERE type = 'open' LIMIT 1").get() as { id: string }).id;
  const wa = (o: object = {}) => { const v = w.cleanWaSequence({ name: "W", trigger: { type: "manual" }, active: true, steps: [{ id: "a", template: { name: "one", language: "en", params: [] } }], ...o }, null, cleanTemplate); assert.ok("value" in v); return w.waSequences.create(v.value, "u"); };
  const mail = (o: object = {}) => e.sequences.save({ name: "E", trigger: { type: "manual" }, steps: [{ id: "a", wait: 0, unit: "days", subject: "s", body: "b" }], active: true, ...o });
  const person = (name: string) => { const i = ++n; return db.lead.create({ name, email: `p${i}@example.com`, phone: `98555000${String(i).padStart(2, "0")}`, stageId: stage, source: "x" } as never); };
  /** On an email series, with its one email sent and the series finished */
  const mailed = (s: import("../lib/email-db").Sequence, l: { id: string; email: string | null; name: string; contactId?: string | null }, extra: object = {}) => {
    const x = e.enrollments.enroll(s, { email: l.email!, name: l.name, leadId: l.id, contactId: l.contactId ?? null, ...extra })!;
    const r = e.recipients.add({ enrollmentId: x.id, email: l.email!, name: l.name, contactId: null });
    e.enrollments.advance(x.id, 1, null);
    return { id: x.id, r: r.id };
  };
  const onWa = (s: { id: string }) => (d.prepare("SELECT phone, status, reason, untilPaid FROM WaEnrollment WHERE sequenceId = ? ORDER BY rowid").all(s.id) as { phone: string; status: string; reason: string | null; untilPaid: number }[]);
  return { db, d, e, w, j, wa, mail, person, mailed, onWa };
}
const DAY = 864e5;

test("people who opened nothing carry on in WhatsApp, after the wait, once", async () => {
  const { d, e, j, wa, mail, person, mailed, onWa } = await world();
  const to = wa(), s = mail({ handoff: { id: to.id, days: 2, who: "unseen" } });
  const quiet = person("Quiet"), read = person("Read"), wrote = person("Wrote"), left = person("Left"), dead = person("Dead"), chat = person("Chat"), none = person("None");
  const old = new Date(Date.now() - 1000).toISOString();
  mailed(s, quiet);
  const r = mailed(s, read), a = mailed(s, wrote), u = mailed(s, left); mailed(s, chat); mailed(s, none);
  d.prepare("UPDATE EmailRecipient SET openedAt = 'x' WHERE id = ?").run(r.r); e.recipients.replied(a.r, "x"); d.prepare("UPDATE EmailRecipient SET unsubscribedAt = 'x' WHERE id = ?").run(u.r);
  e.enrollments.enroll(s, { email: dead.email!, name: "Dead", leadId: dead.id }); e.enrollments.stopFor(dead.email!, "bounced");
  d.prepare("UPDATE EmailEnrollment SET createdAt = ?").run(old);
  const { default: db } = await import("../lib/db");
  const conv = db.conversation.upsertByWaId({ waId: `91${chat.phone}`, phone: `91${chat.phone}`, name: "Chat" });
  db.message.create({ conversationId: conv.id, waMessageId: "m1", direction: "inbound", type: "text", body: "hello", status: "delivered" } as never);
  d.prepare("UPDATE Lead SET phone = NULL WHERE id = ?").run(none.id); d.prepare("UPDATE Contact SET phone = NULL, phoneKey = NULL WHERE name = 'None'").run();

  j.runJourneys(Date.now() + DAY);
  assert.equal(onWa(to).length, 0, "not before two days");
  j.runJourneys(Date.now() + 3 * DAY); j.runJourneys(Date.now() + 4 * DAY);
  assert.deepEqual(onWa(to).map((x) => x.phone).sort(), [quiet, dead].map((l) => `91${l.phone}`).sort());
  assert.deepEqual((d.prepare("SELECT passed, COUNT(*) AS n FROM EmailEnrollment WHERE sequenceId = ? GROUP BY passed ORDER BY passed").all(s.id) as { passed: number; n: number }[]).map((x) => x.n), [5, 2]);
});

test("WhatsApp carries on by email, never round in circles, and old finishers aren't swept in", async () => {
  const { d, e, w, j, wa, mail, person } = await world();
  const back = wa({ name: "Back" }), to = mail({ handoff: { id: back.id, days: 0, who: "all" } }), s = wa({ handoff: null });
  const early = person("Early"), late = person("Late"), out = person("Out");
  const finish = (l: { id: string; phone: string | null; contactId?: string | null }) => { assert.ok(w.waEnrollments.start(w.waSequences.get(s.id)!, { phone: l.phone, leadId: l.id, contactId: l.contactId })); d.prepare("UPDATE WaEnrollment SET status = 'done', nextAt = NULL WHERE leadId = ? AND sequenceId = ?").run(l.id, s.id); };
  finish(early);
  const cur = w.waSequences.get(s.id)!;
  w.waSequences.update(cur, { ...cur, handoff: { id: to.id, days: 0, who: "unseen" } });
  finish(late); finish(out);
  (await import("../lib/wa-consent")).setConsent(`91${out.phone}`, "out", { source: "team" });
  j.runJourneys(Date.now() + 1000);
  assert.deepEqual(e.enrollments.of(to.id).map((x) => x.email), [late.email]);
  // Email back to WhatsApp, whose series leads to the same email series again: stops there
  w.waSequences.update(back, { ...back, handoff: { id: to.id, days: 0, who: "all" } });
  for (let i = 1; i < 6; i++) { d.prepare("UPDATE EmailEnrollment SET status = 'done' WHERE status = 'active'").run(); d.prepare("UPDATE WaEnrollment SET status = 'done' WHERE status = 'active'").run(); j.runJourneys(Date.now() + i * 1000 + 1000); }
  assert.equal(e.enrollments.of(to.id).length, 1);
  assert.equal((d.prepare("SELECT COUNT(*) AS n FROM WaEnrollment WHERE sequenceId = ?").get(back.id) as { n: number }).n, 1);
});

test("a reply in one app stops the other, unless that series goes on after replies", async () => {
  const { e, w, j, wa, mail, person, onWa } = await world();
  const l = person("Both"), a = mail(), b = wa(), keep = mail({ stopOnReply: false });
  const start = () => { e.enrollments.enroll(a, { email: l.email!, leadId: l.id }); e.enrollments.enroll(keep, { email: l.email!, leadId: l.id }); };
  start(); w.waEnrollments.start(b, { phone: l.phone, leadId: l.id });
  const other = person("Other"); e.enrollments.enroll(a, { email: other.email!, leadId: other.id });
  j.repliedOn("whatsapp", `91${l.phone}`);
  const of = (id: string, email: string) => e.enrollments.of(id).find((x) => x.email === email)!;
  assert.deepEqual([of(a.id, l.email!).reason, of(keep.id, l.email!).status, of(a.id, other.email!).status], ["replied on WhatsApp", "active", "active"]);
  j.repliedOn("email", l.email!.toUpperCase());
  assert.equal(onWa(b)[0].reason, "replied by email");
});

test("a paid invoice isn't chased in the other app, and one paid later stops there", async () => {
  const { d, e, j, wa, mail, person, mailed, onWa } = await world();
  const to = wa(), s = mail({ trigger: { type: "invoice_overdue" }, handoff: { id: to.id, days: 0, who: "all" } });
  const cols = (d.prepare("PRAGMA table_info(Invoice)").all() as { name: string; type: string; notnull: number; dflt_value: unknown }[]);
  const invoice = (id: string, paid: number) => {
    const known: Record<string, unknown> = { id, type: "invoice", number: id, status: "sent", total: 1000, paid, publicToken: id, createdAt: "x", updatedAt: "x" };
    const need = cols.filter((x) => x.name in known || (x.notnull && x.dflt_value == null));
    d.pragma("foreign_keys = OFF");
    d.prepare(`INSERT INTO Invoice (${need.map((x) => x.name).join(",")}) VALUES (${need.map(() => "?").join(",")})`).run(...need.map((x) => known[x.name] ?? (x.type === "INTEGER" || x.type === "REAL" ? 0 : "")));
    d.pragma("foreign_keys = ON");
  };
  invoice("i1", 1000); invoice("i2", 0);
  const p1 = person("Paid"), p2 = person("Owes");
  mailed(s, p1, { invoiceId: "i1" }); mailed(s, p2, { invoiceId: "i2" });
  j.runJourneys(Date.now() + 1000);
  assert.deepEqual(onWa(to).map((x) => [x.phone, x.untilPaid]), [[`91${p2.phone}`, 1]]);
  assert.ok(e.sequences.get(s.id)!.handoff);
});

test("only people with both apps can link them", async () => {
  const { db, j, wa, mail } = await world();
  const to = wa(), s = mail(), h = { id: to.id, days: 1, who: "all" as const };
  const u = { id: "x", role: "user", apps: JSON.stringify(["email"]) } as never, admin = { id: "a", role: "admin", apps: null } as never;
  assert.equal(j.handoffChoices("email", u), null); assert.match(j.handoffError("email", u, null, h)!, /access to WhatsApp/); assert.equal(j.handoffError("email", u, h, h), null, "left as it was");
  assert.ok(j.handoffChoices("email", admin)!.some((x) => x.id === to.id)); assert.equal(j.handoffError("email", admin, null, h), null);
  assert.match(j.handoffError("email", admin, null, { ...h, id: s.id })!, /Pick/);
  db.settings.set("modules.enabled", JSON.stringify(["crm", "email"]));
  assert.equal(j.handoffChoices("email", admin), null);
});
