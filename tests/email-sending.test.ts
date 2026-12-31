import { mock, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { abSize, clearWinner } from "../lib/email-ab";
import { bodyToDesign, designToBody, inkOn, newBlock, safeUrl, stripDesign, unfilled, type Block } from "../lib/email-blocks";
import { BLANK, READY } from "../lib/email-ready";
import { checkDomain } from "../lib/email-domain";

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "snd-")), "t.db");
process.env.UPLOAD_DIR = path.dirname(process.env.DB_PATH);
process.env.APP_URL = "https://crm.example.com";
// Stand in for the licence signature check, in this process only (as in mcp.test.ts)
process.env.LICENCE_PRIVATE_KEY = crypto.generateKeyPairSync("ed25519").privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
mock.method(crypto, "verify", () => true);

/** SMTP server that takes everything, and remembers who got which subject */
function smtp(): Promise<{ port: number; got: { to: string; subject: string; raw: string }[]; close: () => void }> {
  const got: { to: string; subject: string; raw: string }[] = [];
  const srv = net.createServer((s) => {
    let data = false, buf = "", to = "";
    s.on("error", () => {}); s.write("220 sink\r\n");
    s.on("data", (b) => {
      buf += b.toString("latin1");
      for (;;) {
        const i = buf.indexOf(data ? "\r\n.\r\n" : "\r\n"); if (i < 0) return;
        const part = buf.slice(0, i); buf = buf.slice(i + (data ? 5 : 2));
        if (data) { got.push({ to, subject: /^Subject: (.*)$/m.exec(part)?.[1].trim() ?? "", raw: part }); data = false; s.write("250 ok\r\n"); }
        else if (/^EHLO/i.test(part)) s.write("250-sink\r\n250 AUTH PLAIN\r\n");
        else if (/^AUTH/i.test(part)) s.write("235 ok\r\n");
        else if (/^DATA/i.test(part)) { data = true; s.write("354 go\r\n"); }
        else if (/^QUIT/i.test(part)) { s.write("221 bye\r\n"); s.end(); }
        else { const r = /^RCPT TO:<([^>]+)>/i.exec(part); if (r) to = r[1]; s.write("250 ok\r\n"); }
      }
    });
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ port: (srv.address() as net.AddressInfo).port, got, close: () => srv.close() })));
}

test("subject test sizes, and when a gap means something", () => {
  assert.equal(abSize(1000, 20), 100);
  assert.equal(abSize(100, 20), 10, "at least 10 a side");
  assert.equal(abSize(15, 20), 8, "too few: everyone is in it");
  assert.equal(abSize(200, 100), 100);
  assert.equal(clearWinner(30, 100, 50, 100), true);
  assert.equal(clearWinner(5, 20, 7, 20), false);
  assert.equal(clearWinner(0, 0, 5, 10), false);
});

test("block emails: round trip, safe HTML, nothing unfinished goes out", () => {
  const blocks: Block[] = [
    { ...newBlock("heading"), text: "नमस्ते <b>x</b> {{first_name|there}}" } as Block,
    { ...newBlock("text"), text: "**Big** sale at https://shop.in/a?x=1&y=2.\nNow --> here" } as Block,
    { ...newBlock("button"), text: "No link yet" } as Block,
    { ...newBlock("button"), text: "Go", url: "javascript:alert(1)" } as Block,
    { ...newBlock("button"), text: "Shop", url: "shop.in/sale" } as Block,
    { ...newBlock("image"), src: "https://x.in/a.png\" onerror=\"x" } as Block,
  ];
  const body = designToBody({ accent: "#ffee00", blocks }), html = stripDesign(body);
  assert.deepEqual(bodyToDesign(body), { accent: "#ffee00", blocks });
  assert.ok(!html.includes("dbs:") && !html.includes("<b>x</b>") && !html.includes("javascript") && !html.includes("No link yet") && !html.includes("onerror"));
  assert.match(html, /<strong>Big<\/strong>/); assert.match(html, /href="https:\/\/shop\.in\/a\?x=1&amp;y=2"/); assert.match(html, /href="https:\/\/shop\.in\/sale"/);
  assert.equal(inkOn("#ffee00"), "#111827"); assert.equal(inkOn("#4f46e5"), "#ffffff");
  assert.equal(safeUrl("not a link"), ""); assert.equal(safeUrl("{{invoice_link}}"), "{{invoice_link}}");
  assert.equal(bodyToDesign("<p>Hi</p>"), null); assert.equal(bodyToDesign("<!--dbs:broken-->x"), null);
  assert.ok(bodyToDesign(BLANK));
  for (const t of READY) { assert.ok(bodyToDesign(t.body), t.id); assert.ok(unfilled(t.subject, t.body), `${t.id} can't go out untouched`); }
  assert.equal(unfilled("Hi", body), null);
});

test("domain check: what's missing, wrong or fine", async () => {
  const dns = (z: Record<string, string[]>) => async (n: string) => z[n] ?? [];
  const run = async (z: Record<string, string[]>, host = "smtp.hostinger.com", addr = "info@shop.in") => Object.fromEntries((await checkDomain(addr, host, dns(z))).checks.map((c) => [c.id, c]));
  const none = await run({});
  assert.equal(none.spf.state, "bad"); assert.equal(none.spf.fix?.value, "v=spf1 include:_spf.mail.hostinger.com ~all");
  assert.equal(none.dkim.state, "unknown", "not found isn't proof it's off"); assert.equal(none.dmarc.state, "warn");
  const ok = await run({ "shop.in": ["google-site-verification=x", "v=spf1 include:_spf.mail.hostinger.com ~all"], "hostingermail-a._domainkey.shop.in": ["v=DKIM1; k=rsa; p=MIGf"], "_dmarc.shop.in": ["v=DMARC1; p=none; sp=reject"] });
  assert.deepEqual([ok.spf.state, ok.dkim.state, ok.dmarc.state], ["good", "good", "good"]); assert.match(ok.dmarc.text, /p=none/);
  assert.equal((await run({ "shop.in": ["v=spf1 a ~all", "v=spf1 mx ~all"] })).spf.state, "bad");
  assert.equal((await run({ "shop.in": ["v=spf1 include:_spf.google.com ~all"] })).spf.state, "warn");
  assert.equal((await run({ "k._domainkey.shop.in": ["v=DKIM1; p="] })).dkim.state, "unknown");
  assert.equal((await run({ "_dmarc.shop.in": ["v=DMARC1; p=reject"] }, "smtp.hostinger.com", "a@mail.shop.in")).dmarc.state, "good", "a subdomain follows the main domain");
  assert.equal((await run({}, "smtp.gmail.com", "me@gmail.com")).free.state, "warn");
  assert.equal((await checkDomain("a@shop.in", "smtp.zoho.in", dns({}), async () => false)).checks[0].state, "unknown");
  const broken = await checkDomain("a@shop.in", "smtp.zoho.in", async () => { throw new Error("timeout"); });
  assert.deepEqual(broken.checks.map((c) => c.state), ["unknown", "unknown", "unknown"], "a failed lookup isn't a missing record");
});

test("A/B subject, then the winner; again to non-openers; the weekly limit", async () => {
  const { default: db } = await import("../lib/db");
  const { campaigns, edb, emailSettings, lists, mailboxes, recipients, saveEmailSettings, suppression } = await import("../lib/email-db");
  const { audienceOf, queueCampaign, runCampaigns } = await import("../lib/email-api");
  edb();
  db.settings.set("modules.enabled", JSON.stringify(["crm", "email"]));
  const srv = await smtp();
  const m = mailboxes.create({ name: "S", address: "sales@example.com", smtpHost: "127.0.0.1", smtpPort: srv.port, smtpSecure: false, imapHost: null, username: "u", password: "p", perMinute: 600 } as never);
  const list = lists.create("L", null);
  lists.add(list.id, Array.from({ length: 50 }, (_, i) => ({ email: `p${i}@example.org` })));
  suppression.add("p0@example.org", "unsubscribed");
  const go = (id: string) => { queueCampaign(id); campaigns.setStatus(id, "sending"); };
  const c = campaigns.save({ name: "C", subject: "One", body: designToBody({ accent: "#4f46e5", blocks: [{ ...newBlock("text"), text: "Hi" } as Block] }), mailboxId: m.id, listIds: [list.id], ab: { subjectB: "Two", percent: 20, hours: 4, metric: "opened" } }, null);
  go(c.id);
  let s = campaigns.stats(c.id);
  assert.deepEqual([s.queued, s.held, s.skipped], [20, 29, 1]);
  await runCampaigns();
  assert.deepEqual([srv.got.filter((g) => g.subject === "One").length, srv.got.filter((g) => g.subject === "Two").length], [10, 10]);
  assert.ok(!srv.got[0].raw.includes("dbs:"), "the design never leaves the app");
  for (const r of campaigns.recipients(c.id, "all").filter((x) => x.variant === "b").slice(0, 4)) recipients.opened(r.id);
  await runCampaigns();
  assert.equal(campaigns.get(c.id)!.status, "sending", "waiting for the result, not finished");
  assert.ok(campaigns.get(c.id)!.abDecideAt! > new Date().toISOString());
  await runCampaigns();
  assert.equal(srv.got.length, 20, "nobody else gets it before the time is up");
  campaigns.setDecideAt(c.id, new Date(Date.now() - 1000).toISOString());
  await runCampaigns(); await runCampaigns(); await runCampaigns();
  assert.equal(campaigns.get(c.id)!.abWinner, "b"); assert.equal(campaigns.get(c.id)!.status, "sent");
  assert.equal(srv.got.length, 49); assert.equal(new Set(srv.got.map((g) => g.to)).size, 49, "each person once");
  assert.equal(srv.got.slice(20).every((g) => g.subject === "Two"), true);
  assert.deepEqual([campaigns.variantStats(c.id).a.sent, campaigns.variantStats(c.id).b.sent], [10, 10], "the rest don't blur the comparison");

  // Again, to those who didn't open: worked out when it goes, so a late opener is left out
  const again = campaigns.save({ name: "C2", subject: "Three", body: "<p>Hi</p>", mailboxId: m.id, resendOf: c.id }, null);
  assert.equal(audienceOf(again).length, 45);
  recipients.opened(campaigns.recipients(c.id, "all").find((r) => r.status === "sent" && !r.openedAt)!.id);
  saveEmailSettings({ ...emailSettings(), maxPerWeek: 1 });
  go(again.id); await runCampaigns(); await runCampaigns();
  s = campaigns.stats(again.id);
  assert.deepEqual([s.sent, s.skipped], [0, 44]);
  assert.match(campaigns.recipients(again.id, "failed")[0].error!, /this week/);
  saveEmailSettings({ ...emailSettings(), maxPerWeek: 2 });
  const third = campaigns.save({ ...again, id: undefined, name: "C3" }, null);
  go(third.id); await runCampaigns();
  assert.equal(campaigns.stats(third.id).sent, 44);
  srv.close();
});

test("pictures: only real ones, and no way out of the folder", async () => {
  const { readImage, saveImage } = await import("../lib/email-images");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const name = saveImage(png)!;
  assert.match(name, /\.png$/); assert.equal(readImage(name)?.mime, "image/png");
  assert.equal(saveImage(Buffer.from("<svg onload=alert(1)>")), null);
  assert.equal(readImage("../t.db"), null); assert.equal(readImage("%2e%2e/t.png"), null);
});
