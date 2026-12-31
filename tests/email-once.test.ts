import { mock, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "once-")), "t.db");
process.env.APP_URL = "https://crm.example.com";
// Stand in for the licence signature check, in this process only (as in mcp.test.ts)
process.env.LICENCE_PRIVATE_KEY = crypto.generateKeyPairSync("ed25519").privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
mock.method(crypto, "verify", () => true);

type Trouble = "login" | "at-data" | "halfway" | "after-close" | "after-reset" | "after-421" | "after-452" | "none";
/** SMTP server that breaks off at a chosen moment. `got` = whole messages that reached it. */
function smtp(): Promise<{ port: number; got: string[]; set: (t: Trouble) => void; close: () => void }> {
  const got: string[] = [];
  let trouble: Trouble = "none";
  const srv = net.createServer((s) => {
    let data = false, buf = "", to = "";
    s.on("error", () => {}); s.write("220 sink\r\n");
    s.on("data", (b) => {
      buf += b.toString("latin1");
      for (;;) {
        if (data && trouble === "halfway" && buf.length > 50_000) return void s.destroy();
        const i = buf.indexOf(data ? "\r\n.\r\n" : "\r\n"); if (i < 0) return;
        const line = buf.slice(0, i); buf = buf.slice(i + (data ? 5 : 2));
        if (data) {
          data = false;
          if (trouble === "after-421") { s.end("421 4.3.2 shutting down\r\n"); return; }
          if (trouble === "after-452") { s.write("452 4.5.3 daily sending limit reached\r\n"); continue; }
          got.push(to);
          if (trouble === "after-close") return void s.end();
          if (trouble === "after-reset") return void s.resetAndDestroy();
          s.write("250 ok\r\n");
        } else if (/^EHLO/i.test(line)) s.write("250-sink\r\n250 AUTH PLAIN\r\n");
        else if (/^AUTH/i.test(line)) s.write(trouble === "login" ? "535 5.7.8 bad password\r\n" : "235 ok\r\n");
        else if (/^DATA/i.test(line)) { if (trouble === "at-data") return void s.destroy(); data = true; s.write("354 go\r\n"); }
        else if (/^QUIT/i.test(line)) s.end("221 bye\r\n");
        else { to = /^RCPT TO:<([^>]+)>/i.exec(line)?.[1] ?? to; s.write("250 ok\r\n"); }
      }
    });
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ port: (srv.address() as net.AddressInfo).port, got, set: (t) => { trouble = t; }, close: () => srv.close() })));
}

async function world(port: number) {
  const { default: db } = await import("../lib/db");
  const e = await import("../lib/email-db");
  e.edb();
  db.settings.set("modules.enabled", JSON.stringify(["crm", "email"]));
  const box = () => e.mailboxes.create({ name: "S", address: "sales@example.com", smtpHost: "127.0.0.1", smtpPort: port, smtpSecure: false, imapHost: null, username: "u", password: "p", sync: false } as never);
  return { ...e, box };
}

test("a dropped connection never sends the same campaign email twice, and never loses anyone", async (t) => {
  const srv = await smtp(), { campaigns, lists, box } = await world(srv.port);
  t.after(srv.close);
  const { queueCampaign } = await import("../lib/email-api");
  const { MailboxDown, sendTracked } = await import("../lib/email-send");
  const m = box(), list = lists.create("L", null);
  lists.add(list.id, [{ email: "amit@example.org" }]);
  const attempt = async (trouble: Trouble, body = "<p>Hi</p>") => {
    const c = campaigns.save({ name: trouble, subject: "Offer", body, mailboxId: m.id, listIds: [list.id] }, null);
    queueCampaign(c.id); srv.set(trouble); srv.got.length = 0;
    const r = campaigns.recipients(c.id, "all")[0];
    const res = await sendTracked(m, c.body, c.subject, { email: r.email }, r);
    return { res, row: campaigns.recipients(c.id, "all")[0], got: srv.got.length };
  };
  // It reached the server: whatever happened next, it isn't sent again
  for (const at of ["after-close", "after-reset"] as const) {
    const { res, row, got } = await attempt(at);
    assert.equal(got, 1, at); assert.equal(res, "failed", at); assert.equal(row.status, "failed", at);
    assert.match(row.error ?? "", /may have arrived/, at);
  }
  // Lost partway: from here that looks the same as lost at the end, so it's treated the same
  assert.equal((await attempt("halfway", `<p>${"long ".repeat(400_000)}</p>`)).res, "failed");
  // It can't have gone out, or the server said it didn't take it: the person stays in the queue
  for (const [at] of [["login"], ["at-data"], ["after-421"], ["after-452"]] as [Trouble][]) {
    const { res, row, got } = await attempt(at);
    assert.equal(got, 0, at); assert.ok(res instanceof MailboxDown, at); assert.equal(row.status, "queued", at);
  }
  assert.equal((await attempt("none")).res, "sent");
});

test("automated emails move on after a dropped connection instead of repeating", async (t) => {
  const srv = await smtp(), { edb, enrollments, sequences, box } = await world(srv.port);
  t.after(srv.close);
  const { runEmail } = await import("../lib/email-api");
  const m = box();
  const s = sequences.save({ name: "Welcome", mailboxId: m.id, trigger: { type: "manual" }, steps: [{ id: "a", wait: 0, unit: "days", subject: "One", body: "<p>One</p>" }], stopOnReply: true, active: true, handoff: null } as never);
  enrollments.enroll(s, { email: "bina@example.org", name: "Bina", contactId: null, leadId: null, invoiceId: null });
  srv.set("after-close");
  await runEmail(); await runEmail();
  assert.deepEqual(srv.got, ["bina@example.org"]);
  assert.equal((edb().prepare("SELECT status FROM EmailEnrollment WHERE email = 'bina@example.org'").get() as { status: string }).status, "done");
});
