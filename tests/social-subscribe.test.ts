import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

// Isolated database and a stand-in for the Graph API (both set before lib/ is imported)
process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "crm-social-")), "test.db");

const APP = "111", OTHER_APP = "222", PAGE = "100000000001";
let subs: Record<string, string[]> = {};
let refuse: string[] = [];
const srv = http.createServer((req, res) => {
  const u = new URL(req.url!, "http://x"), p = u.pathname.replace(/^\/v[\d.]+\//, "");
  const send = (code: number, body: unknown) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
  if (p === "app") return send(200, { id: APP });
  if (p === `${PAGE}/subscribed_apps` && req.method === "POST") {
    const fields = u.searchParams.get("subscribed_fields")!.split(",");
    const bad = fields.find((f) => refuse.includes(f));
    if (bad) return send(403, { error: { message: `No permission for ${bad}`, code: 200 } });
    subs[APP] = fields; // Meta replaces the whole list
    return send(200, { success: true });
  }
  if (p === `${PAGE}/subscribed_apps`) return send(200, { data: Object.entries(subs).map(([id, subscribed_fields]) => ({ id, subscribed_fields })) });
  if (p === PAGE) return send(200, u.searchParams.get("fields") === "access_token" ? {} : { name: "Test Page", instagram_business_account: { id: "9", username: "test" } });
  send(404, { error: { message: "Unexpected request" } });
});

/* eslint-disable @typescript-eslint/no-explicit-any */
let connect: any, db: any;
before(async () => {
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  process.env.META_GRAPH_BASE = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  db = (await import("../lib/db")).default;
  ({ connect } = await import("../lib/social"));
});
after(() => { srv.closeAllConnections(); srv.close(); });
beforeEach(() => {
  subs = { [OTHER_APP]: ["leadgen"] }; // another app's lead subscription must not count as ours
  refuse = [];
  db.settings.setMany({ "meta.pageId": PAGE, "social.pageToken": "page-token", "meta.leadsToken": "", "social.via": "" });
});

const INBOX = ["feed", "message_echoes", "messages", "messaging_postbacks"];
const ours = () => [...subs[APP]].sort();

test("first one-click connect with leads on subscribes the Page to leads", async () => {
  const r = await connect({ leads: true });
  assert.deepEqual(ours(), [...INBOX, "leadgen"].sort());
  assert.equal(r.warning, null);
  assert.deepEqual(subs[OTHER_APP], ["leadgen"]);
});

test("leads off leaves leads out, and never removes an existing lead subscription", async () => {
  await connect({ leads: false });
  assert.deepEqual(ours(), INBOX);
  subs[APP] = ["leadgen"];
  await connect({ leads: false });
  assert.ok(ours().includes("leadgen"));
});

test("Reconnect repairs a one-click connection that is missing leads, but leaves a manual one alone", async () => {
  subs[APP] = [...INBOX];
  db.settings.setMany({ "social.via": "connect", "meta.leadsToken": "page-token" });
  await connect();
  assert.ok(ours().includes("leadgen"));
  subs[APP] = [...INBOX];
  db.settings.setMany({ "social.via": "manual", "meta.leadsToken": "own-token" });
  await connect();
  assert.deepEqual(ours(), INBOX);
});

test("if Meta refuses leads the inbox still connects, with a warning", async () => {
  refuse = ["leadgen"];
  const r = await connect({ leads: true });
  assert.deepEqual(ours(), INBOX);
  assert.match(r.warning, /Instant Form leads/);
});

test("without message permission, comments and leads still connect", async () => {
  refuse = ["messages"];
  const r = await connect({ leads: true });
  assert.deepEqual(ours(), ["feed", "leadgen"]);
  assert.match(r.warning, /comments only/);
});
