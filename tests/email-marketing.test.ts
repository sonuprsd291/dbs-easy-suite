import { mock, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { credit, acted, opened } from "../lib/marketing/attribution";
import { isAutoReply, parseBounce } from "../lib/email-bounce";

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mkt-")), "t.db");
process.env.APP_URL = "https://crm.example.com";
// A fresh install has no licence, so every app is locked. Stand in for the signature check, in this process only (as in mcp.test.ts)
process.env.LICENCE_PRIVATE_KEY = crypto.generateKeyPairSync("ed25519").privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
mock.method(crypto, "verify", () => true);
const DAY = 86_400_000;
const ago = (d: number) => new Date(Date.now() - d * DAY).toISOString();

const dsn = (id: string, status: string, diag: string, action = "failed") => [
  "From: Mail Delivery Subsystem <mailer-daemon@example.net>", "To: sales@example.com", "Subject: Delivery Status Notification", "Message-ID: <dsn-1@example.net>",
  'Content-Type: multipart/report; boundary="b1";', " report-type=delivery-status", "", "--b1", "Content-Type: text/plain", "", "Sorry.", "--b1", "Content-Type: message/delivery-status", "",
  "Reporting-MTA: dns; example.net", "", "Final-Recipient: rfc822; gone@example.org", `Action: ${action}`, `Status: ${status}`, `Diagnostic-Code: smtp; ${diag}`, "", "--b1", "Content-Type: text/rfc822-headers", "",
  `Message-ID: ${id}`, "Subject: Offer", "", "--b1--", ""].join("\r\n");

test("credit goes to the last email someone acted on, inside its window", () => {
  const now = Date.now();
  const r = credit([
    opened("campaign:a", ["e:x@x.co"], now - 20 * DAY), acted("campaign:a", ["e:x@x.co"], now - 20 * DAY), opened("campaign:b", ["e:x@x.co"], now - 3 * DAY),
    opened("campaign:c", ["c:7", "e:y@y.co"], now - 10 * DAY),
  ], [
    { kind: "lead", keys: ["e:x@x.co"], at: now - 10 * DAY, value: 0 }, // a was clicked: 30 days
    { kind: "sale", keys: ["e:x@x.co", "c:1"], at: now, value: 500 }, // b was opened later
    { kind: "sale", keys: ["c:7"], at: now, value: 900 }, // c's open is 10 days old: too long
    { kind: "won", keys: ["c:7", "e:y@y.co"], at: now - 5 * DAY, value: 70 }, // two keys, one person: counted once
    { kind: "sale", keys: ["e:x@x.co"], at: now - 25 * DAY, value: 1 }, // before anything was sent
  ]);
  assert.deepEqual(r.get("campaign:a"), { leads: 1, won: 0, wonValue: 0, sales: 0, revenue: 0 });
  assert.deepEqual(r.get("campaign:b"), { leads: 0, won: 0, wonValue: 0, sales: 1, revenue: 500 });
  assert.deepEqual(r.get("campaign:c"), { leads: 0, won: 1, wonValue: 70, sales: 0, revenue: 0 });
});

test("bounce notices: dead addresses, temporary trouble, and mail that isn't a bounce", () => {
  const dead = parseBounce(dsn("<m1@example.com>", "5.0.0", "550-5.1.1 The email account that you tried to reach does not exist."))!;
  assert.equal(dead.dead, true); assert.equal(dead.recipient, "gone@example.org"); assert.deepEqual(dead.messageIds, ["<m1@example.com>"]);
  assert.equal(parseBounce(dsn("<m1@example.com>", "5.2.2", "552 5.2.2 mailbox full, user account over quota"))!.dead, false);
  assert.equal(parseBounce(dsn("<m1@example.com>", "5.7.1", "550 5.7.1 message refused as spam, recipient address not found in allow list"))!.dead, false);
  assert.equal(parseBounce(dsn("<m1@example.com>", "4.4.1", "timed out", "delayed")), null);
  assert.equal(parseBounce("From: a@b.co\r\nContent-Type: text/plain\r\n\r\nAction: failed\r\nStatus: 5.1.1"), null);
  assert.equal(isAutoReply(new Map([["auto-submitted", "auto-replied"]])), true);
  assert.equal(isAutoReply(new Map([["auto-submitted", "no"]])), false);
});

async function world() {
  const { default: db, getDb } = await import("../lib/db");
  const { edb } = await import("../lib/email-db");
  const inv = await import("../lib/invoice-db");
  inv.listInvoices(); edb();
  db.settings.set("modules.enabled", JSON.stringify(["crm", "invoice", "email"]));
  return { db, d: getDb() };
}

test("segments are live, and never match everyone by accident", async () => {
  const { db, d } = await world();
  const { resolveSegment, cleanRules, usableFields } = await import("../lib/marketing/segments");
  const stages = d.prepare("SELECT id, type FROM Stage").all() as { id: string; type: string }[];
  const open = stages.find((s) => s.type === "open")!.id, won = stages.find((s) => s.type === "won")!.id;
  const lead = (name: string, email: string | null, stageId: string, source: string, extra = {}) => db.lead.create({ name, email, phone: null, stageId, source, value: 1000, ...extra } as never);
  const amit = lead("Amit", "Amit@Example.org", open, "meta");
  lead("Bina", "bina@example.org", won, "website");
  // Chetan: an old website lead that was won, and a new Meta one that's open
  lead("Chetan", "chetan@example.org", won, "website"); lead("Chetan", "chetan@example.org", open, "meta");
  lead("No Email", null, open, "meta");
  d.prepare("UPDATE Lead SET isDemo = 1 WHERE id = ?").run(lead("Sample", "sample@example.org", open, "meta").id);
  const who = (rules: unknown[], match = "all") => {
    const r = cleanRules({ match, rules }, usableFields()); assert.ok("value" in r, JSON.stringify(r));
    return resolveSegment(r.value, "email").map((p) => p.name).sort();
  };
  const meta = { field: "source", op: "in", value: ["Meta"] }, isWon = { field: "stage_type", op: "in", value: ["won"] };
  assert.deepEqual(who([meta]), ["Amit", "Chetan"]);
  assert.deepEqual(who([meta, isWon]), [], "both must be true of the same lead");
  assert.deepEqual(who([meta, isWon], "any"), ["Amit", "Bina", "Chetan"]);
  assert.deepEqual(who([{ field: "stage_type", op: "not_in", value: ["won"] }]), ["Amit"], "none of = no lead of theirs");
  assert.deepEqual(who([{ field: "bought", op: "no" }]), ["Amit", "Bina", "Chetan"]);
  db.lead.update(amit.id, { stageId: won });
  assert.deepEqual(who([isWon]), ["Amit", "Bina", "Chetan"], "moves in by itself");
  assert.ok("error" in cleanRules({ rules: [] }, usableFields()));
  assert.ok("error" in cleanRules({ rules: [{ field: "stage", op: "in", value: [] }] }, usableFields()));
  assert.ok("error" in cleanRules({ rules: [{ field: "last_paid", op: "within", value: "" }] }, usableFields()));
  // Billing off: "never bought" can't be known, so nobody (not everybody) gets it
  db.settings.set("modules.enabled", JSON.stringify(["crm", "email"]));
  assert.deepEqual(resolveSegment({ match: "all", rules: [{ field: "bought", op: "no" }] }, "email"), []);
  db.settings.set("modules.enabled", JSON.stringify(["crm", "invoice", "email"]));
});

/** SMTP server whose answer to MAIL / RCPT can be changed */
function smtp(answer: (line: string) => string | null): Promise<{ port: number; count: () => number; close: () => void }> {
  let mails = 0;
  const srv = net.createServer((s) => {
    let data = false, buf = "";
    s.on("error", () => {}); s.write("220 sink\r\n");
    s.on("data", (b) => {
      buf += b.toString("latin1");
      for (;;) {
        if (data) { const i = buf.indexOf("\r\n.\r\n"); if (i < 0) return; mails++; buf = buf.slice(i + 5); data = false; s.write("250 ok\r\n"); continue; }
        const i = buf.indexOf("\r\n"); if (i < 0) return;
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        const say = answer(line);
        if (say) s.write(`${say}\r\n`);
        else if (/^EHLO/i.test(line)) s.write("250-sink\r\n250 AUTH PLAIN\r\n");
        else if (/^AUTH/i.test(line)) s.write("235 ok\r\n");
        else if (/^DATA/i.test(line)) { data = true; s.write("354 go\r\n"); }
        else if (/^QUIT/i.test(line)) { s.write("221 bye\r\n"); s.end(); }
        else s.write("250 ok\r\n");
      }
    });
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ port: (srv.address() as net.AddressInfo).port, count: () => mails, close: () => srv.close() })));
}

test("a campaign end to end: segment, mailbox trouble, reply, bounce, sale", async () => {
  const { db, d } = await world();
  const { campaigns, edb, lists, mailboxes, suppression } = await import("../lib/email-db");
  const { queueCampaign, audienceOf } = await import("../lib/email-api");
  const { MailboxDown, sendTracked, storeIncoming } = await import("../lib/email-send");
  const { segments } = await import("../lib/marketing/segments");
  const { emailResults, visibleResults } = await import("../lib/email-results");
  let down = true;
  const srv = await smtp((l) => (down && /^AUTH/i.test(l) ? "535 5.7.8 bad password" : /^RCPT TO:<nobody@/i.test(l) ? "550 5.1.1 no such user" : /^RCPT TO:<strict@/i.test(l) ? "550 5.7.1 blocked by policy" : null));
  const m = mailboxes.create({ name: "S", address: "sales@example.com", smtpHost: "127.0.0.1", smtpPort: srv.port, smtpSecure: false, imapHost: null, username: "u", password: "p" } as never);
  const list = lists.create("L", null);
  lists.add(list.id, ["amit@example.org", "gone@example.org", "nobody@example.org", "strict@example.org", "left@example.org"].map((email) => ({ email })));
  suppression.add("left@example.org", "unsubscribed");
  const seg = segments.save({ name: "Won", rules: { match: "all", rules: [{ field: "stage_type", op: "in", value: ["won"] }] } });
  const c = campaigns.save({ name: "C", subject: "Offer", body: "<p>Hi</p>", mailboxId: m.id, listIds: [list.id], segmentIds: [seg.id] }, null);
  assert.equal(audienceOf(c).length, 7, "amit is on both and counted once");
  assert.equal(queueCampaign(c.id), 6);
  const queued = () => campaigns.recipients(c.id, "all").filter((r) => r.status === "queued");
  const first = queued()[0];
  assert.ok((await sendTracked(m, c.body, c.subject, { email: first.email }, first)) instanceof MailboxDown);
  assert.equal(queued().length, 6, "a refused login loses nobody");
  down = false;
  for (const r of queued()) await sendTracked(m, c.body, c.subject, { email: r.email }, r);
  const by = (e: string) => campaigns.recipients(c.id, "all").find((r) => r.email === e)!;
  assert.equal(srv.count(), 4);
  assert.equal(suppression.has("nobody@example.org"), true);
  assert.equal(by("strict@example.org").status, "failed");
  assert.equal(suppression.has("strict@example.org"), false, "a policy block isn't a dead address");

  // A made-up notice changes nothing (and is kept as mail); a real one blocks the address and stays out of the inbox
  assert.equal(await storeIncoming(m, Buffer.from(dsn("<made-up@example.com>", "5.1.1", "no such user")), 1, null), true);
  assert.equal(suppression.has("gone@example.org"), false);
  assert.equal(await storeIncoming(m, Buffer.from(dsn(by("gone@example.org").messageId!, "5.1.1", "no such user")), 2, null), false);
  assert.equal(suppression.has("gone@example.org"), true);
  assert.equal(by("gone@example.org").status, "bounced");

  const reply = (id: string, auto: boolean) => Buffer.from(["From: Amit <amit@example.org>", "To: sales@example.com", "Subject: Re: Offer", `Message-ID: ${id}`, `In-Reply-To: ${by("amit@example.org").messageId}`, ...(auto ? ["Auto-Submitted: auto-replied"] : []), "Content-Type: text/plain", "", "Hello"].join("\r\n"));
  await storeIncoming(m, reply("<ooo@example.org>", true), 3, null);
  assert.equal(by("amit@example.org").repliedAt, null);
  await storeIncoming(m, reply("<real@example.org>", false), 4, null);
  assert.ok(by("amit@example.org").repliedAt);
  const st = campaigns.stats(c.id);
  assert.deepEqual([st.total, st.sent, st.replied, st.bounced, st.failed, st.skipped], [7, 4, 1, 1, 2, 1]);

  edb().prepare("UPDATE EmailRecipient SET repliedAt = ?, openedAt = ? WHERE email = 'amit@example.org'").run(ago(1), ago(1));
  const bill = (id: string, createdAt: string, paid: number, recurringId: string | null = null) => {
    d.prepare("INSERT INTO Invoice (id, type, number, status, customerName, customerEmail, issueDate, total, paid, publicToken, recurringId, createdAt, updatedAt) VALUES (?, 'invoice', ?, 'paid', 'Amit', 'AMIT@example.org', '2026-01-01', ?, ?, ?, ?, ?, ?)").run(id, id, paid, paid, id, recurringId, createdAt, createdAt);
    d.prepare("INSERT INTO InvoicePayment (id, invoiceId, amount, paidOn, tds, createdAt) VALUES (?, ?, ?, ?, 0, ?)").run(`p${id}`, id, paid, createdAt.slice(0, 10), createdAt);
  };
  bill("new", new Date().toISOString(), 1_180_000); bill("before", ago(3), 500_000); bill("auto", new Date().toISOString(), 90_000, "rec1");
  const r = emailResults(true).get(`campaign:${c.id}`)!;
  assert.equal(r.revenue, 11_800); assert.equal(r.sales, 1);
  const staff = visibleResults({ role: "user", apps: ["email"] } as never, r);
  assert.deepEqual(staff, { leads: null, won: null, wonValue: null, sales: null, revenue: null }, "no Billing or CRM access, no numbers");
  assert.ok(db);
  srv.close();
});
