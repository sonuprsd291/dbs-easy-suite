import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

// Isolated database and a stand-in for the Graph API (both set before lib/ is imported)
process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "crm-leadlog-")), "test.db");

let fail = "";
const srv = http.createServer((req, res) => {
  const u = new URL(req.url!, "http://x"), id = u.pathname.split("/").pop();
  res.writeHead(fail ? 400 : 200, { "Content-Type": "application/json" });
  if (fail) return res.end(JSON.stringify({ error: { message: fail } }));
  if (u.searchParams.get("fields") === "name") return res.end(JSON.stringify({ name: "Test form" }));
  res.end(JSON.stringify({ id, created_time: new Date().toISOString(), form_id: "9", field_data: [{ name: "full_name", values: ["Test Person"] }, { name: "email", values: [`${id}@example.com`] }] }));
});

/* eslint-disable @typescript-eslint/no-explicit-any */
let processPagePayload: any, leadLog: any, logRefused: any, relay: any, db: any;
before(async () => {
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  process.env.META_GRAPH_BASE = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  db = (await import("../lib/db")).default;
  ({ processPagePayload } = await import("../lib/meta-page-events"));
  ({ leadLog, logRefused } = await import("../lib/meta-lead-log"));
  relay = (await import("../app/api/meta/relay/route")).POST;
});
after(() => { srv.closeAllConnections(); srv.close(); });
beforeEach(() => {
  fail = "";
  for (const k of ["leadimport.recent", "leadimport.refused.connect", "leadimport.refused.app"]) db.settings.delete(k);
  db.settings.setMany({ "meta.leadsToken": "token", "meta.relaySecret": "relay-secret" });
});

const lead = (id: string) => ({ object: "page", entry: [{ id: "1", changes: [{ field: "leadgen", value: { leadgen_id: id } }] }] });
const send = (body: unknown, secret: string) => {
  const raw = JSON.stringify(body), ts = String(Math.floor(Date.now() / 1000));
  const sig = "sha256=" + crypto.createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex");
  return relay(new Request("http://x/api/meta/relay", { method: "POST", body: raw, headers: { "x-dbs-relay-timestamp": ts, "x-dbs-relay-signature": sig } }));
};

test("a lead relayed by the connect service is added and logged, then logged as already received", async () => {
  assert.equal((await send(lead("501"), "relay-secret")).status, 200);
  await processPagePayload(lead("501"));
  assert.deepEqual(leadLog().recent.map((l: any) => [l.via, l.id, l.result]), [["app", "501", "duplicate"], ["connect", "501", "created"]]);
});

test("a failed import shows Meta's error without any token, asks for a retry, and the retry works", async () => {
  fail = "(#200) Missing permission access_token=secret123 EAAabcdefghijklmnop";
  assert.equal((await send(lead("502"), "relay-secret")).status, 500);
  const [l] = leadLog().recent;
  assert.equal(l.result, "failed");
  assert.match(l.error, /\(#200\) Missing permission/);
  assert.doesNotMatch(l.error, /secret123|EAAabc/);
  fail = "";
  assert.equal((await send(lead("502"), "relay-secret")).status, 200);
  assert.equal(leadLog().recent[0].result, "created");
});

test("a wrongly signed relay is refused and noted, at most once a minute", async () => {
  assert.equal((await send(lead("503"), "other-secret")).status, 401);
  const first = leadLog().refused[0];
  assert.equal(first.via, "connect");
  logRefused("connect", "again");
  assert.deepEqual(leadLog().refused, [first]);
  assert.equal(leadLog().recent.length, 0);
});

test("only the last 8 are kept, and a broken log never stops a lead", async () => {
  for (let i = 0; i < 10; i++) await processPagePayload(lead(`60${i}`));
  assert.equal(leadLog().recent.length, 8);
  db.settings.set("leadimport.recent", "not json");
  assert.equal(await processPagePayload(lead("700")), true);
  assert.equal(leadLog().recent[0].id, "700");
});
