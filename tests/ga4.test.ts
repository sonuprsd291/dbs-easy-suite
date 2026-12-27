import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { NextRequest } from "next/server";

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ga4-test-")), "test.db");

/* eslint-disable @typescript-eslint/no-explicit-any */
let db: any, conv: any, normaliseInbound: any, track: any;
let calls: { url: URL; body: any }[] = [];
let reply: () => Response = () => new Response(null, { status: 204 });
const realFetch = globalThis.fetch;

before(async () => {
  db = (await import("../lib/db")).default;
  conv = await import("../lib/conversions");
  ({ normaliseInbound } = await import("../lib/tracking"));
  track = await import("../app/crm-track.js/route");
  globalThis.fetch = (async (url: string, init: any) => { calls.push({ url: new URL(url), body: JSON.parse(init.body) }); return reply(); }) as any;
});
after(() => { globalThis.fetch = realFetch; });
beforeEach(() => {
  calls = []; reply = () => new Response(null, { status: 204 });
  db.settings.setMany({ "ga4.measurementId": "G-ABC123", "ga4.apiSecret": "s3cret", "ga4.leadEvent": "generate_lead" });
});

const nowSec = () => Math.floor(Date.now() / 1000);
const make = (over = {}) => db.lead.create({ name: "Asha Rao", phone: "+919876543210", email: "asha@example.com", source: "google", stageId: "new", value: 0, gaClientId: "111.222", gaSessionId: String(nowSec() - 60), ...over });
const row = (id: string, event: string) => db.conversionEvent.recent(500).find((r: any) => r.leadId === id && r.event === event && r.platform === "ga4");

test("ga4: funnel sends each event once, value only on converted, no personal data", async () => {
  const lead = make();
  await conv.fireConversions(lead);
  const won = db.lead.update(lead.id, { stageId: "won", value: 25000 });
  await conv.fireStageConversions(won);
  await conv.fireStageConversions(won);
  assert.deepEqual(calls.map((c) => c.body.events[0].name), ["generate_lead", "qualify_lead", "close_convert_lead"]);
  const [first, qualified, converted] = calls;
  assert.equal(first.url.pathname, "/mp/collect");
  assert.equal(first.url.searchParams.get("measurement_id"), "G-ABC123");
  assert.equal(first.url.searchParams.get("api_secret"), "s3cret");
  assert.equal(first.body.client_id, "111.222");
  assert.equal(first.body.events[0].params.session_id, lead.gaSessionId);
  assert.equal(qualified.body.events[0].params.value, undefined);
  assert.equal(converted.body.events[0].params.value, 25000);
  assert.equal(converted.body.events[0].params.currency, "INR");
  assert.doesNotMatch(JSON.stringify(calls), /Asha|9876543210|example\.com/);
  assert.equal(row(lead.id, "converted").status, "sent");
});

test("ga4: skipped without a client ID, setup, or when the lead event is off", async () => {
  const manual = make({ gaClientId: null });
  await conv.fireConversions(manual);
  assert.equal(row(manual.id, "lead").status, "skipped");
  db.settings.setMany({ "ga4.leadEvent": "off" });
  assert.equal((await conv.fireGa4Event(make(), "lead")).status, "skipped");
  assert.equal(calls.length, 0);
  assert.equal((await conv.fireGa4Event(make(), "qualified")).status, "sent");
  db.settings.delete("ga4.measurementId");
  assert.equal((await conv.fireGa4Event(make(), "qualified")).status, "skipped");
});

test("ga4: an old session isn't rejoined; failures are logged and retried", async () => {
  const lead = make({ gaSessionId: String(nowSec() - 3 * 86400), stageId: "qualified" });
  reply = () => new Response(null, { status: 500 });
  await conv.fireStageConversions(lead);
  assert.equal(row(lead.id, "qualified").status, "failed");
  assert.equal(calls[0].body.events[0].params.session_id, undefined);
  reply = () => new Response(null, { status: 204 });
  await conv.fireStageConversions(lead);
  assert.equal(row(lead.id, "qualified").status, "sent");
});

test("ga4: test mode uses the validator and reports its messages", async () => {
  reply = () => Response.json({ validationMessages: [] });
  assert.equal((await conv.fireGa4Event(make(), "converted", { validateOnly: true })).status, "sent");
  assert.equal(calls[0].url.pathname, "/debug/mp/collect");
  reply = () => Response.json({ validationMessages: [{ description: "bad name" }] });
  const r = await conv.fireGa4Event(make(), "converted", { validateOnly: true });
  assert.equal(r.status, "failed");
  assert.match(r.detail, /bad name/);
});

test("ga4: inbound IDs are cleaned", () => {
  const n = (raw: object) => normaliseInbound({ name: "A", ...raw });
  assert.equal(n({ ga_client_id: "GA1.1.123.456" }).gaClientId, "123.456");
  assert.equal(n({ ga_client_id: "123.456", ga_session_id: "1746825440" }).gaSessionId, "1746825440");
  assert.equal(n({ ga_client_id: "<script>" }).gaClientId, undefined);
  assert.equal(n({ ga_session_id: "nope" }).gaSessionId, undefined);
});

test("ga4: the website script reads GA cookies in both formats and picks the right property", async () => {
  const run = async (cookie: string) => {
    const js = await (await track.GET(new NextRequest("https://crm.example.com/crm-track.js"))).text();
    const jar = new Map(cookie.split("; ").map((c) => [c.split("=")[0], c.slice(c.indexOf("=") + 1)]));
    const document = { get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join("; "); }, set cookie(v: string) { const kv = v.split("; ")[0]; jar.set(kv.split("=")[0], kv.slice(kv.indexOf("=") + 1)); }, currentScript: null, referrer: "", readyState: "loading", addEventListener() {} };
    const window: any = {};
    vm.runInNewContext(js, { window, document, location: { search: "", host: "x.com", hostname: "x.com", href: "https://x.com/" }, navigator: { userAgent: "t" }, URLSearchParams });
    return window.CRMTrack.get();
  };
  const gs2 = await run("_ga=GA1.1.123.456; _ga_OTHER=GS2.1.s1700000001$o1; _ga_ABC123=GS2.1.s1746825440$o14$g0$t1746825440$j60$l0$h0");
  assert.equal(gs2.ga_client_id, "123.456");
  assert.equal(gs2.ga_session_id, "1746825440");
  assert.equal((await run("_ga_ABC123=GS1.1.1700000002.3.1.1700000050.0.0.0; _ga=GA1.2.9.8")).ga_session_id, "1700000002");
  assert.equal((await run("_ga=GA1.1.123.456; _ga_OTHER=GS2.1.s1700000001$o1")).ga_session_id, undefined);
  assert.equal((await run("a=b")).ga_client_id, undefined);
  db.settings.delete("ga4.measurementId");
  assert.equal((await run("_ga_OTHER=GS2.1.s1700000001$o1")).ga_session_id, "1700000001");
});
