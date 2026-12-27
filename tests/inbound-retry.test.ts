import { test, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "inbound-retry-test-")), "test.db");
process.env.SESSION_SECRET ||= "test-session-secret-test-session-secret";

/* eslint-disable @typescript-eslint/no-explicit-any */
let route: any, inbound: any, db: any, getDb: any;
before(async () => {
  const m = (await import("../lib/db")) as any;
  db = m.default; getDb = m.getDb;
  inbound = await import("../lib/inbound");
  route = await import("../app/api/leads/inbound/route");
});

const send = async (body: object) => {
  const r = await route.POST(new NextRequest("http://crm.test/api/leads/inbound", {
    method: "POST", headers: { "x-crm-key": inbound.getInboundKey(), "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  assert.equal(r.status, 201);
  return (await r.json()).id as string;
};
const leads = () => (getDb().prepare("SELECT COUNT(*) AS n FROM Lead").get() as { n: number }).n;
const notes = (id: string) => (getDb().prepare("SELECT COUNT(*) AS n FROM LeadNote WHERE leadId = ?").get(id) as { n: number }).n;
const form = { name: "Asha", email: "asha@example.com", message: "Price?", event_id: "cf7_s12", site: "https://one.example", tags: "website", stage: "new" };

test("a retried submission returns its lead instead of making a second one", async () => {
  const id = await send(form);
  const n = leads(), k = notes(id);
  assert.equal(await send(form), id);
  assert.deepEqual(await Promise.all([send(form), send(form)]), [id, id]);
  assert.equal(leads(), n);
  assert.equal(notes(id), k);
});

test("real enquiries are never dropped", async () => {
  const ids = [await send(form)];
  ids.push(await send({ ...form, site: "https://two.example" }));                  // same ID on another website
  ids.push(await send({ ...form, name: "Ravi", email: "ravi@example.com" }));       // ID used again after a reinstall
  ids.push(await send({ ...form, event_id: "cf7_s13" }));                          // the same person, a new submission
  const { event_id: _e, ...noId } = form; void _e;
  ids.push(await send(noId), await send(noId));                                    // sender without IDs: as before
  assert.equal(new Set(ids).size, 6);
});

test("a retry follows a merged lead, and sending again after a delete makes the lead again", async () => {
  const a = await send({ ...form, event_id: "m1" }), b = await send({ ...form, event_id: "m2" });
  db.lead.merge(a, b);
  assert.equal(await send({ ...form, event_id: "m2" }), a);
  getDb().prepare("DELETE FROM Lead WHERE id = ?").run(a);
  assert.notEqual(await send({ ...form, event_id: "m2" }), a);
});

test("with one open lead per phone, a retry doesn't add a second 'Enquired again'", async () => {
  const first = await send({ name: "Kiran", phone: "9876543210", event_id: "p1" });
  const again = { name: "Kiran", phone: "9876543210", event_id: "p2" };
  const id = await send(again);
  assert.equal(id, first);
  const k = notes(id);
  assert.equal(await send(again), id);
  assert.equal(notes(id), k);
});

test("move script: a moved client follows releases, whatever the old CRM used", () => {
  const src = fs.readFileSync(path.join(__dirname, "../scripts/move-from-crm.sh"), "utf8");
  const step = src.slice(src.indexOf('say "1/6'), src.indexOf('say "2/6'));
  const run = (old: string, own?: string) => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "move-"));
    fs.mkdirSync(d + "/old"); fs.mkdirSync(d + "/new");
    fs.writeFileSync(d + "/old/.env", old);
    if (own !== undefined) fs.writeFileSync(d + "/new/.env", own);
    execFileSync("bash", ["-euo", "pipefail", "-c", `say() { :; }; OLD="${d}/old"; NEW="${d}/new"\n${step}`]);
    return fs.readFileSync(d + "/new/.env", "utf8");
  };
  assert.equal(run("CRM_PORT=3001"), "CRM_PORT=3001\nCRM_UPDATE_CHANNEL=release\n");
  assert.equal(run("CRM_UPDATE_CHANNEL=main\nCRM_PORT=3001\n"), "CRM_PORT=3001\nCRM_UPDATE_CHANNEL=release\n");
  assert.equal(run("", "CRM_UPDATE_CHANNEL=main\n"), "CRM_UPDATE_CHANNEL=main\n"); // chosen for the suite itself
});
