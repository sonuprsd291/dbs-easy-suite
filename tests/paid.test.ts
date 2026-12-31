// DBS Easy Ads: the Hub's figures beside CRM leads, who may look and who may approve. The Hub is a stand-in on this machine.
import { after, before, mock, test } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { buildOverview, lastDays, parseHubAds, platformOf } from "../lib/paid-rules";

(globalThis as Record<string, unknown>).AsyncLocalStorage = AsyncLocalStorage;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "paid-"));
process.env.DB_PATH = path.join(dir, "t.db");
// A fresh install has no licence, so every app is locked. Stand in for the signature check, in this process only
process.env.LICENCE_PRIVATE_KEY = crypto.generateKeyPairSync("ed25519").privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
mock.method(crypto, "verify", () => true);

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222", CHANGE = "33333333-3333-4333-8333-333333333333";
const KEY: Record<string, string> = { [A]: `dbs_ads_a_${"a".repeat(32)}`, [B]: `dbs_ads_b_${"b".repeat(32)}` };
const range = lastDays(30), week = lastDays(7);
const answer = (id: string, more: Json = {}): Json => ({
  clientId: id, client: id === A ? "Own shop" : "Client B", currency: "INR", range, syncedAt: null, canApprove: true,
  platforms: [{ platform: "meta", spend: 1000, prevSpend: 500, clicks: 10, impressions: 100, leads: 9, campaignRange: week, crm: { leads: 4, won: 1, wonValue: 700 } }],
  campaigns: [{ id: "111", platform: "meta", name: "Water", status: "ACTIVE", spend: 300, clicks: 3, leads: 3, crm: { leads: 2, won: 0, wonValue: 0 } }],
  waiting: [{ id: CHANGE, platform: "meta", action: "budget_change", title: "Raise budget", reason: "Cheap leads", status: "draft", error: null, createdAt: null }], recent: [], ...more,
});
const none = { source: null, medium: null, campaign: null, content: null, term: null, id: null };
const clicks = { google: false, meta: false, microsoft: false, tiktok: false, whatsappAd: false };
const lead = (o: Json = {}): Json => ({ createdAt: `${lastDays(3).start} 08:00:00`, source: "meta", utm: { ...none, ...o.utm }, clicks: { ...clicks, ...o.clicks }, stage: { name: "", type: o.won ? "won" : "open" }, value: 0, invoiced: 0, ...("source" in o ? { source: o.source } : {}), ...("createdAt" in o ? { createdAt: o.createdAt } : {}), ...(o.value ? { value: o.value } : {}) });

let hub: http.Server, url = "";
let asked: { method: string; path: string; key: string; body: Json | null }[] = [], reply: { status: number; body: Json } | null = null;
let send: (as: string, method: string, p: string, body?: Json) => Promise<{ status: number; body: Json }>;
let db: any; // eslint-disable-line @typescript-eslint/no-explicit-any

before(async () => {
  hub = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c)).on("end", () => {
      const key = (req.headers.authorization ?? "").replace("Bearer ", ""), id = Object.keys(KEY).find((k) => KEY[k] === key);
      asked.push({ method: req.method!, path: req.url!, key, body: raw ? JSON.parse(raw) : null });
      const r = reply ?? (!id ? { status: 401, body: {} } : req.method === "POST" ? { status: 200, body: { status: "live", error: null } } : { status: 200, body: answer(id) });
      res.writeHead(r.status, { "Content-Type": "application/json" }).end(JSON.stringify(r.body));
    });
  });
  await new Promise<void>((ok) => hub.listen(0, "127.0.0.1", ok));
  url = `http://127.0.0.1:${(hub.address() as { port: number }).port}`;

  db = (await import("../lib/db")).default;
  const { NextRequest } = await import("next/server");
  const { SESSION_COOKIE } = await import("../lib/session") as Json;
  const { setSessionCookie } = await import("../lib/auth");
  const { NextResponse } = await import("next/server");
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
  const inRequest = <T>(fn: () => T): T => workAsyncStorage.run({ route: "/api/paid", forceStatic: true } as never, () => workUnitAsyncStorage.run({ type: "request", phase: "action" } as never, fn));
  const routes: Json = { overview: await import("../app/api/paid/overview/route"), connection: await import("../app/api/paid/connection/route"), changes: await import("../app/api/paid/changes/[id]/route") };

  db.settings.set("modules.enabled", JSON.stringify(["core", "crm", "paid"]));
  const people: Record<string, Json> = {
    admin: db.user.create({ name: "Asha", email: "a@example.com", passwordHash: "x", role: "admin" }),
    looker: db.user.create({ name: "Lata", email: "l@example.com", passwordHash: "x", role: "user", apps: ["paid"] }),
    everyApp: db.user.create({ name: "Esha", email: "e@example.com", passwordHash: "x", role: "user", apps: null }),
  };
  send = async (as, method, p, body) => {
    const login = NextResponse.json({});
    setSessionCookie(login, new NextRequest("http://crm.test/"), people[as] as never);
    const u = new URL(p, "http://crm.test/api/paid/"), [, , , name, id] = u.pathname.split("/");
    const req = new NextRequest(u, { method, headers: { cookie: `${SESSION_COOKIE}=${login.cookies.get(SESSION_COOKIE)!.value}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const res: Response = await inRequest(() => routes[name][method](req, { params: Promise.resolve({ id }) }));
    return { status: res.status, body: await res.json() };
  };
});
after(() => { hub.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test("which platform brought a lead: same answers as the Marketing Hub", () => {
  const of = (o: Json) => platformOf(lead(o) as never);
  assert.equal(of({}), "meta", "a Meta lead form");
  assert.equal(of({ source: "whatsapp", clicks: { whatsappAd: true } }), "meta");
  assert.equal(of({ source: "form", utm: { source: "google", medium: "cpc" } }), "google_ads");
  assert.equal(of({ source: "form", clicks: { google: true } }), "google_ads");
  assert.equal(of({ source: "form", clicks: { meta: true } }), null, "fbclid is on unpaid links too");
  assert.equal(of({ source: "form", utm: { source: "google", medium: "organic" } }), null);
  assert.equal(of({ source: "form", utm: { source: "newsletter", medium: "cpc" } }), null);
  assert.equal(of({ source: "manual" }), null);
  assert.equal(of({ source: "indiamart", clicks: { google: true } }), null);
});

test("own ads: cost per lead and per sale come from this CRM, each campaign over its own dates", () => {
  const ads = parseHubAds(answer(A))!;
  const o = buildOverview(ads, [
    lead({ utm: { id: "111" } }), lead({ utm: { campaign: " water " }, won: true, value: 900 }),
    lead({ utm: { id: "111" }, createdAt: `${lastDays(20).start} 08:00:00` }), // in the 30 days, not in the campaign's 7
    lead({ createdAt: "2020-01-01 08:00:00" }), lead({ source: "manual" }),
  ] as never);
  assert.deepEqual(o.total.crm, { leads: 3, won: 1, wonValue: 900 });
  assert.equal(Math.round(o.total.costPerLead!), 333);
  assert.equal(o.total.costPerSale, 1000);
  assert.deepEqual([o.campaigns[0].crm!.leads, o.campaigns[0].costPerLead], [2, 150]);
});

test("leads that don't name a campaign never make every campaign read 0 leads", () => {
  const ads = parseHubAds(answer(A))!;
  const o = buildOverview(ads, [lead(), lead()] as never);
  assert.equal(o.total.crm!.leads, 2);
  assert.deepEqual([o.campaigns[0].crm, o.campaigns[0].costPerLead], [null, 100]);
  assert.equal(buildOverview(ads, [])!.campaigns[0].crm!.leads, 0); // no CRM leads at all is a real 0
});

test("a day is a day in India", () => {
  const ads = parseHubAds(answer(A))!, at = (createdAt: string) => buildOverview(ads, [lead({ createdAt })] as never).total.crm!.leads;
  const dayBefore = new Date(Date.parse(range.start) - 864e5).toISOString().slice(0, 10);
  assert.equal(at(`${dayBefore} 18:29:59`), 0);
  assert.equal(at(`${dayBefore} 18:30:00`), 1);
  assert.equal(at(`${range.end}T18:29:59.000Z`), 1);
  assert.equal(at(`${range.end}T18:30:00.000Z`), 0);
});

test("no leads is not a cost of zero, and with no CRM the ad platform's count is used", () => {
  const zero = buildOverview(parseHubAds(answer(A))!, []);
  assert.equal(zero.total.costPerLead, null);
  const raw = answer(B); raw.platforms[0].crm = null;
  const o = buildOverview(parseHubAds(raw)!, null);
  assert.equal(o.total.crm, null);
  assert.equal(Math.round(o.total.costPerLead!), 111);
});

test("an answer that isn't the Hub's is refused", () => {
  for (const bad of [null, [], {}, { ...answer(A), clientId: "x" }, { ...answer(A), waiting: undefined }, { ...answer(A), range: { start: "2026-12-30", end: "2026-12-01" } }]) assert.equal(parseHubAds(bad), null);
});

test("connecting: checked before saving, admins only, and the key never comes back", async () => {
  assert.deepEqual((await send("admin", "GET", "overview")).body, { connected: false, admin: true });
  assert.equal((await send("looker", "PUT", "connection", { url, key: KEY[A] })).status, 403);
  for (const bad of ["ftp://hub.example.com", "http://hub.example.com", "https://localhost", "https://10.0.0.1", "https://u:p@hub.example.com"]) assert.equal((await send("admin", "PUT", "connection", { url: bad, key: KEY[A] })).status, 400, bad);
  assert.equal((await send("admin", "PUT", "connection", { url, key: "dbs_mh_" + "a".repeat(32) })).status, 400);
  assert.equal((await send("admin", "PUT", "connection", { url, key: "dbs_ads_wrong_" + "a".repeat(32) })).status, 502);
  assert.deepEqual((await send("admin", "GET", "connection")).body.clients, []);
  await send("admin", "PUT", "connection", { url, key: KEY[A], own: true });
  const { body } = await send("admin", "PUT", "connection", { url, key: KEY[B] });
  assert.deepEqual(body.clients.map((c: Json) => [c.client, c.own]), [["Own shop", true], ["Client B", false]]);
  assert.ok(!JSON.stringify([body, (await send("admin", "GET", "connection")).body]).includes("dbs_ads_"));
});

test("the client selector: each client's ads with their own key, own leads from here and theirs from the Hub", async () => {
  const stage = db.stage.first();
  db.lead.create({ name: "Private Name", phone: "+91 98765 43210", stageId: stage.id, source: "meta", utmCampaign: "Water" });
  // The lead came in today, which "ending yesterday" leaves out: move it back
  (await import("../lib/db")).getDb().prepare("UPDATE Lead SET createdAt = ?").run(`${lastDays(2).start} 08:00:00`);
  const own = (await send("looker", "GET", "overview?days=30")).body, theirs = (await send("looker", "GET", `overview?days=30&client=${B}`)).body;
  assert.deepEqual([own.client, own.total.crm.leads], ["Own shop", 1]);
  assert.deepEqual([theirs.client, theirs.total.crm.leads], ["Client B", 4]);
  assert.equal(asked.at(-1)!.key, KEY[B]);
  assert.equal(own.canDecide, false, "someone who isn't an admin only looks");
  assert.ok(!JSON.stringify(own).includes("Private Name"));
  assert.equal((await send("looker", "GET", `overview?client=${CHANGE}`)).status, 404);
});

test("only people given Ads can open it: \"every app\" doesn't include it", async () => {
  assert.equal((await send("everyApp", "GET", "overview")).status, 403);
  db.settings.set("modules.enabled", JSON.stringify(["core", "crm"]));
  assert.equal((await send("admin", "GET", "overview")).status, 404);
  db.settings.set("modules.enabled", JSON.stringify(["core", "crm", "paid"]));
});

test("approving: an admin, for a named client, sent once with who said yes", async () => {
  asked = [];
  assert.equal((await send("looker", "POST", `changes/${CHANGE}`, { decision: "approve", client: B })).status, 403);
  assert.equal((await send("admin", "POST", `changes/${CHANGE}`, { decision: "approve" })).status, 404);
  assert.equal((await send("admin", "POST", `changes/${CHANGE}`, { decision: "yes", client: B })).status, 400);
  assert.equal((await send("admin", "POST", "changes/not-an-id", { decision: "approve", client: B })).status, 404);
  assert.equal(asked.length, 0, "nothing reached the Hub");
  assert.deepEqual((await send("admin", "POST", `changes/${CHANGE}`, { decision: "approve", client: B })).body, { status: "live", error: null });
  assert.deepEqual(asked, [{ method: "POST", path: `/api/suite/ads/changes/${CHANGE}`, key: KEY[B], body: { decision: "approve", by: "Asha" } }]);
});

test("when the Hub refuses or fails, people get told why and nothing claims to be done", async () => {
  const post = () => send("admin", "POST", `changes/${CHANGE}`, { decision: "approve", client: A });
  for (const [status, says] of [[401, /no longer accepts/], [403, /hasn't allowed/], [409, /already decided/], [500, /had a problem/]] as const) { reply = { status, body: {} }; assert.match((await post()).body.error, says); }
  reply = { status: 200, body: {} };
  assert.match((await post()).body.error, /didn't confirm/);
  reply = { status: 200, body: { status: "failed", error: "Weekly limit reached" } };
  assert.deepEqual((await post()).body, { status: "failed", error: "Weekly limit reached" });
  reply = { status: 401, body: {} };
  const r = await send("admin", "GET", "overview");
  assert.equal(r.status, 502);
  assert.equal(r.body.clients.length, 2, "the selector still works when one client's key is broken");
  reply = null;
});

test("removing a client leaves the others", async () => {
  assert.deepEqual((await send("admin", "DELETE", `connection?client=${A}`)).body.clients.map((c: Json) => c.id), [B]);
});
