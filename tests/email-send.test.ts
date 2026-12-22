import { test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mail-e2e-")), "t.db");
process.env.APP_URL = "https://crm.example.com";

// A tiny SMTP sink that keeps what it receives
function smtpSink(): Promise<{ port: number; mails: string[]; close: () => void }> {
  const mails: string[] = [];
  const srv = net.createServer((s) => {
    let data = false, buf = "";
    s.write("220 sink\r\n");
    s.on("data", (d) => {
      buf += d.toString("utf8");
      for (;;) {
        if (data) { const i = buf.indexOf("\r\n.\r\n"); if (i < 0) return; mails.push(buf.slice(0, i)); buf = buf.slice(i + 5); data = false; s.write("250 ok\r\n"); continue; }
        const i = buf.indexOf("\r\n"); if (i < 0) return;
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (/^EHLO/i.test(line)) s.write("250-sink\r\n250 8BITMIME\r\n");
        else if (/^DATA/i.test(line)) { data = true; s.write("354 go\r\n"); }
        else if (/^QUIT/i.test(line)) { s.write("221 bye\r\n"); s.end(); }
        else s.write("250 ok\r\n");
      }
    });
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ port: (srv.address() as net.AddressInfo).port, mails, close: () => srv.close() })));
}

test("formatted email goes out cleaned, with a read receipt that the kept copy doesn't have", async () => {
  const sink = await smtpSink();
  const { mailboxes, messages, threads, edb } = await import("../lib/email-db");
  const { bodyFrom, sendInThread, newThreadFor } = await import("../lib/email-out");
  const { simpleParser } = await import("mailparser");
  const m = mailboxes.create({ name: "Sales", address: "sales@example.com", fromName: "Sales", smtpHost: "127.0.0.1", smtpPort: sink.port, smtpSecure: false, imapHost: null, username: "u", password: "p" } as never);
  const t = newThreadFor(m, "client@example.org", "Quote");
  const fd = new FormData();
  fd.set("html", '<p>Hi <b>Amit</b>,</p><ul><li>Plan A</li></ul><img src="x" onerror="alert(1)"><script>alert(2)</script><table width="600"><tr><td>Wide</td></tr></table>');
  const body = bodyFrom(fd);
  assert.ok(body.html && !body.html.includes("script") && !body.html.includes("onerror"));
  assert.match(body.text, /Hi Amit,/);
  const msg = await sendInThread(m, t, { to: ["client@example.org"], cc: [], subject: "Quote", text: body.text, html: body.html, files: [], by: "u1", reply: false });
  assert.equal(msg.status, "sent", msg.error ?? "");
  assert.equal(sink.mails.length, 1);
  const out = await simpleParser(sink.mails[0]);
  assert.ok(String(out.html).includes("<b>Amit</b>") && String(out.html).includes("<li>Plan A</li>") && String(out.html).includes('width="600"'));
  assert.match(out.text ?? "", /Hi Amit,/);
  const pixel = /https:\/\/crm\.example\.com\/api\/e\/o\/([A-Za-z0-9]+)/.exec(String(out.html));
  assert.ok(pixel, "sent mail has the read-receipt pixel");
  const kept = messages.get(msg.id)!;
  assert.ok(!kept.html!.includes("/api/e/o/"), "the stored copy has no pixel");
  assert.ok(!("readToken" in kept), "token isn't exposed");
  // a scan right after sending doesn't count; a later open does
  messages.opened(pixel[1]);
  assert.equal(messages.get(msg.id)!.openedAt, null);
  edb().prepare("UPDATE EmailMessage SET createdAt = ? WHERE id = ?").run(new Date(Date.now() - 60_000).toISOString(), msg.id);
  const { GET } = await import("../app/api/e/o/[token]/route");
  const res = await GET({} as never, { params: Promise.resolve({ token: pixel[1] }) });
  assert.equal(res.headers.get("content-type"), "image/gif");
  const seen = messages.get(msg.id)!;
  assert.ok(seen.openedAt); assert.equal(seen.opens, 1);
  assert.equal(threads.get(t.id)!.snippet?.startsWith("Hi Amit"), true);
  sink.close();
});
