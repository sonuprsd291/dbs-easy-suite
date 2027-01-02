// The CRM's Ads tab: the Hub's figures beside CRM leads, what one lead cost, and who may look. The Hub is a stand-in on this machine.
import { after, before, mock, test } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { around, buildOverview, lastDays, leadCost, parseHubAds, platformOf, type HubAds } from "../lib/paid-rules";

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
const lead = (o: Json = {}): Json => ({ id: "x", createdAt: `${lastDays(3).start} 08:00:00`, source: "meta", utm: { ...none, ...o.utm }, clicks: { ...clicks, ...o.clicks }, stage: { name: "", type: o.won ? "won" : "open" }, value: 0, invoiced: 0, ...("source" in o ? { source: o.source } : {}), ...("createdAt" in o ? { createdAt: o.createdAt } : {}), ...(o.value ? { value: o.value } : {}) });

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
      const r = reply ?? (!id ? { status: 401, body: {} } : { status: 200, body: answer(id) });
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
  const routes: Json = { overview: await import("../app/api/paid/overview/route"), connection: await import("../app/api/paid/connection/route"), lead: await import("../app/api/paid/lead/route") };

  db.settings.set("modules.enabled", JSON.stringify(["core", "crm"]));
  const people: Record<string, Json> = {
    admin: db.user.create({ name: "Asha", email: "a@example.com", passwordHash: "x", role: "admin" }),
    member: db.user.create({ name: "Lata", email: "l@example.com", passwordHash: "x", role: "user", apps: null }),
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

test("what one lead cost: its campaign's figure for recent days, else the platform's average", () => {
  const ads = parseHubAds(answer(A))!, l = lead({ utm: { id: "111" } }), old = lead({ utm: { id: "111" }, createdAt: `${lastDays(20).start} 08:00:00` }), bare = lead(), all = [l, old, bare] as never[];
  const of = (x: Json) => leadCost(ads, all, x as never);
  assert.deepEqual([of(l)!.campaign, of(l)!.amount, of(l)!.per], ["Water", 300, "campaign"]);
  assert.deepEqual([of(old)!.campaign, Math.round(of(old)!.amount!), of(old)!.per], ["Water", 333, "platform"]);
  assert.deepEqual([of(bare)!.campaign, of(bare)!.per], [null, "platform"]);
  assert.equal(of(lead({ source: "manual" })), null);
  assert.equal(leadCost({ ...ads, platforms: [], campaigns: [] }, all, bare as never)!.amount, null, "no spend known: no made-up cost");
  const now = Date.parse("2026-12-31T06:00:00Z");
  assert.deepEqual(around("2026-12-31", now), { start: "2026-12-01", end: "2026-12-30" });
  assert.deepEqual(around("2026-11-10", now), { start: "2026-10-27", end: "2026-11-25" });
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

// An ad account that sent nothing, one that isn't connected and one that ran for ₹0 are three different answers. The Hub marks them; its zeros alone don't tell.
const NONE = { spend: 0, clicks: 0, impressions: 0, leads: 0, hasData: false }, STOPPED = { ...NONE, prevSpend: null }, SILENT = { ...NONE, prevSpend: 0, hadData: false }, STARTED = { prevSpend: null, hadData: false };
/** Google Ads and Meta side by side: each spent 1,000 for 10 leads, 5 of them in the CRM, and 800 before, unless the test says otherwise. */
const both = (google: Json, meta: Json = {}, more: Json = {}) => parseHubAds({
  ...answer(B), connected: { google_ads: true, meta: true }, ...more,
  platforms: [{ platform: "google_ads", ...google }, { platform: "meta", ...meta }].map((p) => ({ spend: 1000, prevSpend: 800, clicks: 10, impressions: 100, leads: 10, hasData: true, hadData: true, campaignRange: week, crm: { leads: 5, won: 1, wonValue: 700 }, ...p })),
})!;
const NO_GOOGLE = { connected: { google_ads: false, meta: true } }, NO_ACCOUNT = { connected: { google_ads: false, meta: false } };

test("an ad account without data: no spend and no cost instead of 0, and its CRM leads don't make the other one look cheaper", () => {
  const o = buildOverview(both(STOPPED), null), [google, meta] = o.platforms;
  assert.deepEqual([google.spend, google.leads, google.costPerLead, google.costPerSale, google.gap], [null, null, null, null, "No data in this period"]);
  assert.deepEqual([meta.spend, meta.leads, meta.costPerLead, meta.gap], [1000, 10, 200, null]);
  assert.deepEqual([o.total.spend, o.total.costPerLead, o.total.costPerSale], [1000, 200, 1000]);
  assert.deepEqual([google.crm!.leads, o.total.crm], [5, { leads: 10, won: 2, wonValue: 1400 }], "what reached the CRM is known, also without ad data");
  const own = buildOverview(both(STOPPED), [lead(), lead({ source: "google" }), lead({ source: "google" })] as never);
  assert.deepEqual([own.total.crm!.leads, own.total.costPerLead, own.platforms[0].costPerLead], [3, 1000, null], "the same with this workspace's own leads");
  const noCrm = buildOverview(both({ ...STOPPED, crm: null }, { crm: null }), null);
  assert.deepEqual([noCrm.total.crm, noCrm.total.adLeads, noCrm.total.costPerLead], [null, 10, 100]);
});

test("no ad account sent anything: the total is unknown too", () => {
  for (const google of [STOPPED, SILENT]) {
    const { total } = buildOverview(both(google, STOPPED), null);
    assert.deepEqual([total.spend, total.prevSpend, total.adLeads, total.costPerLead, total.costPerSale, total.gap], [null, null, null, null, null, "No data in this period"]);
    assert.equal(total.crm!.leads, 10);
  }
});

test("not connected is not the same as no data", () => {
  const o = buildOverview(both(STOPPED, {}, NO_GOOGLE), null);
  assert.deepEqual([o.platforms.map((p) => p.gap), o.total.gap], [["Not connected", null], "Google Ads not connected"]);
  assert.equal(buildOverview(both({}, {}, NO_ACCOUNT), null).platforms[0].gap, null, "figures from before it was disconnected stay");
  assert.equal(buildOverview(both(STOPPED, SILENT, NO_GOOGLE), null).total.gap, "No data in this period", "Meta is connected");
  assert.equal(buildOverview(both(STOPPED, SILENT, NO_ACCOUNT), null).total.gap, "Not connected");
  // No platform at all: there is nothing to show, and the page still knows why
  const empty = (more: Json) => buildOverview(parseHubAds({ ...answer(A), platforms: [], campaigns: [], ...more })!, [lead()] as never);
  assert.deepEqual([empty(NO_ACCOUNT).accounts, empty(NO_GOOGLE).accounts], [NO_ACCOUNT.connected, NO_GOOGLE.connected]);
  assert.deepEqual([empty(NO_ACCOUNT).total.spend, empty(NO_ACCOUNT).total.adLeads, empty(NO_ACCOUNT).total.crm], [null, null, null], "not 0 spent, and not 0 leads in a CRM that has one");
});

test("Google and Meta added up: without data in one of the periods there is no change, and that platform is named", () => {
  const of = (...args: Parameters<typeof both>) => { const { prevSpend, gap } = buildOverview(both(...args), null).total; return [prevSpend, gap]; };
  assert.deepEqual(of({}), [1600, null]);
  assert.deepEqual(of(STOPPED), [null, "No data for Google Ads"]);
  assert.deepEqual(of({}, STARTED), [null, "No earlier data for Meta Ads"]);
  assert.deepEqual(of(STARTED, STOPPED), [null, "No data for Meta Ads"], "the one that stopped goes first");
  assert.deepEqual(of(STARTED, STARTED), [null, null], "nothing before at all: no change, and no one to name");
  assert.deepEqual(of(SILENT), [800, null], "nothing in either period, listed for its campaigns: the other one is still compared");
});

test("ads that ran and spent nothing are a real 0", () => {
  const ran = { spend: 0, leads: 0, clicks: 0 }, o = buildOverview(both(ran, ran), null);
  assert.deepEqual([o.platforms[0].spend, o.platforms[0].leads, o.platforms[0].costPerLead, o.platforms[0].gap], [0, 0, 0, null]);
  assert.deepEqual([o.total.spend, o.total.prevSpend, o.total.adLeads, o.total.costPerLead, o.total.gap], [0, 1600, 0, 0, null]);
});

test("a Hub that doesn't say what is missing is read as before", () => {
  const o = buildOverview(parseHubAds({ ...answer(B), platforms: [{ ...answer(B).platforms[0], spend: 0 }] })!, null);
  assert.deepEqual([o.total.spend, o.total.prevSpend, o.total.gap, o.platforms[0].gap, o.platforms[0].hadData, o.accounts], [0, 500, null, null, true, { google_ads: true, meta: true }]);
});

test("campaigns stand under the days their own figures cover", () => {
  // Google's were last read five days before Meta's: its account failed, or isn't connected any more
  const earlier = lastDays(7, Date.now() - 5 * 864e5), c = (platform: string, id: string, spend: number) => ({ ...answer(B).campaigns[0], platform, id, spend });
  const of = (google: Json, meta: Json, campaigns = [c("meta", "m1", 500), c("google_ads", "g1", 900), c("google_ads", "g2", 100)]) => {
    const o = buildOverview(both(google, meta, { campaigns }), null);
    return { lists: o.campaignLists.map((l) => [l.platform, l.label, l.range]), ids: o.campaigns.map((x) => x.id) };
  };
  assert.deepEqual(of({}, {}), { lists: [[null, "Campaigns", week]], ids: ["g1", "m1", "g2"] }, "the same days: one list, highest spend first");
  assert.deepEqual(of({ campaignRange: earlier }, {}), { lists: [["meta", "Meta Ads campaigns", week], ["google_ads", "Google Ads campaigns", earlier]], ids: ["m1", "g1", "g2"] }, "other days: a list for each, newest first");
  assert.deepEqual(of({}, { campaignRange: earlier }), { lists: [["google_ads", "Google Ads campaigns", week], ["meta", "Meta Ads campaigns", earlier]], ids: ["g1", "g2", "m1"] });
  // Without campaigns the Hub sends the whole period as a platform's dates: they are not the other one's
  assert.deepEqual(of({ campaignRange: range }, {}, [c("meta", "m1", 500)]), { lists: [[null, "Campaigns", week]], ids: ["m1"] });
  assert.deepEqual(of({}, { campaignRange: range }, [c("google_ads", "g1", 900)]), { lists: [[null, "Campaigns", week]], ids: ["g1"] });
  assert.deepEqual(of({}, {}, []), { lists: [], ids: [] });
  // No dates sent: the period asked for, as before. One day in common is not the same days
  assert.deepEqual(of({ campaignRange: null }, { campaignRange: null }).lists, [[null, "Campaigns", range]]);
  for (const other of [range, { start: week.start, end: week.start }]) assert.equal(of({ campaignRange: other }, {}).lists.length, 2);
});

test("a lead from an ad account without data: its campaign, and no made-up cost", () => {
  const ads = parseHubAds({ ...answer(A), platforms: [{ ...answer(A).platforms[0], ...STOPPED }], campaigns: [{ ...answer(A).campaigns[0], spend: 0 }] })!, l = lead({ utm: { id: "111" } });
  const c = leadCost(ads, [l] as never, l as never)!;
  assert.deepEqual([c.campaign, c.amount], [ads.campaigns[0].name, null]);
});

// For another client's ads the Hub counts the leads in that client's CRM and says which days of it were read. A CRM nobody read is not a CRM without leads.
const PERIOD = { start: "2026-12-01", end: "2026-12-30" }, LAST7 = { start: "2026-12-24", end: "2026-12-30" }, FIRST = "2025-11-28", ZERO = { crm: { leads: 0, won: 0, wonValue: 0 } };
const crmRead = (read: string, to: string | null = null, from: string | null = to && FIRST) => ({ crmDays: { read, from, to } });
/** Google Ads and Meta as in both(), and one Meta campaign that spent 300 for 3 leads, 2 of them in the CRM. */
const readFor = (google: Json, meta: Json = google, campaign: Json = {}) => parseHubAds({
  ...answer(B), range: PERIOD, platforms: [{ platform: "google_ads", ...google }, { platform: "meta", ...meta }].map((p) => ({ spend: 1000, prevSpend: 800, clicks: 10, impressions: 100, leads: 10, hasData: true, hadData: true, campaignRange: LAST7, crm: { leads: 5, won: 1, wonValue: 700 }, ...p })),
  campaigns: [{ ...answer(B).campaigns[0], ...campaign }],
})!;

test("a CRM the Hub didn't read: the ad platforms' own count and its cost, never 0 leads", () => {
  for (const mark of [crmRead("none"), crmRead("none", "2026-11-20")]) {
    const o = buildOverview(readFor({ ...ZERO, ...mark }, undefined, { ...ZERO, ...mark }), null);
    assert.deepEqual([o.total.crm, o.total.adLeads, o.total.costPerLead, o.total.costPerSale, o.total.crmGap], [null, 20, 100, null, "CRM not read for these days"]);
    assert.deepEqual([o.platforms[0].crm, o.platforms[0].leads, o.platforms[0].costPerLead], [null, 10, 100]);
    assert.deepEqual([o.campaigns[0].crm, o.campaigns[0].leads, o.campaigns[0].costPerLead, o.campaignLists[0].crmGap], [null, 3, 100, "CRM not read for these days"]);
  }
});

test("a CRM read for some of the days: its leads and which days they cover, without a cost, because the spend covers all of them", () => {
  const of = (mark: Json) => buildOverview(readFor(mark), null);
  const o = of(crmRead("some", "2026-12-20"));
  assert.deepEqual([o.total.crm, o.total.costPerLead, o.total.costPerSale, o.total.crmGap], [{ leads: 10, won: 2, wonValue: 1400 }, null, null, "CRM read 1 Dec to 20 Dec only"]);
  assert.deepEqual([o.platforms[0].crm!.leads, o.platforms[0].spend, o.platforms[0].costPerLead], [5, 1000, null]);
  assert.equal(o.total.prevSpend, 1600, "the spend is known, and so is its change");
  assert.equal(of(crmRead("some", "2027-01-01", "2026-12-12")).total.crmGap, "CRM read 12 Dec to 30 Dec only");
  // Linked again and not read since: the leads from before are known, but not which days they are complete for
  for (const mark of [crmRead("some"), crmRead("some", "2026-11-20")]) assert.equal(of(mark).total.crmGap, "CRM not fully read");
  assert.equal(of({ ...ZERO, ...crmRead("some", "2026-12-20") }).total.costPerLead, null, "0 leads so far is no cost either");
});

test("a CRM read for every day: as before, and 0 leads is a real 0", () => {
  const o = buildOverview(readFor(crmRead("all", "2027-01-01"), undefined, crmRead("all", "2027-01-01")), null), zero = buildOverview(readFor({ ...ZERO, ...crmRead("all", "2027-01-01") }), null);
  assert.deepEqual([o.total.crm!.leads, o.total.costPerLead, o.total.crmGap, o.campaigns[0].costPerLead, o.campaignLists[0].crmGap], [10, 200, null, 150, null]);
  assert.deepEqual([zero.total.crm!.leads, zero.total.costPerLead, zero.total.crmGap], [0, null, null]);
});

test("campaigns cover their own days, so the CRM can be missing for them alone, or only for the others", () => {
  const some = crmRead("some", "2026-12-20"), none = { ...ZERO, ...crmRead("none", "2026-12-20") }, all = crmRead("all", "2026-12-30");
  const late = buildOverview(readFor(some, some, none), null);
  assert.deepEqual([late.total.crmGap, late.campaignLists[0].crmGap, late.campaigns[0].costPerLead], ["CRM read 1 Dec to 20 Dec only", "CRM not read for these days", 100]);
  const part = buildOverview(readFor(some, some, crmRead("some", "2026-12-26")), null);
  assert.deepEqual([part.campaignLists[0].crmGap, part.campaigns[0].crm!.leads, part.campaigns[0].costPerLead], ["CRM read 24 Dec to 26 Dec only", 2, null]);
  assert.equal(buildOverview(readFor(some, some, all), null).campaignLists[0].crmGap, null);
  // Linked again: one campaign has leads from before, the other has nothing known. The note is about the count that is shown
  const two = readFor(some, some, crmRead("some")), again = buildOverview({ ...two, campaigns: [{ ...two.campaigns[0], id: "112", crm: null, crmDays: { read: "none", from: null, to: null } }, ...two.campaigns] }, null);
  assert.deepEqual([again.campaigns.map((c) => c.costPerLead), again.campaignLists[0].crmGap], [[100, null], "CRM not fully read"]);
  // No lead names its campaign: the ad platform's count is shown, and that one is complete
  const unnamed = buildOverview(readFor(some, some, { ...ZERO, ...crmRead("some", "2026-12-26") }), null);
  assert.deepEqual([unnamed.campaigns[0].crm, unnamed.campaigns[0].costPerLead, unnamed.campaignLists[0].crmGap], [null, 100, null]);
});

test("the note on the CRM is about the days of the campaigns it stands over", () => {
  const some = crmRead("some", "2026-12-26"), all = crmRead("all", "2026-12-26"), none = { crm: null, ...crmRead("none") }, older = { start: "2026-12-12", end: "2026-12-18" };
  const notes = (ads: HubAds) => buildOverview(ads, null).campaignLists.map((l) => [l.label, l.range, l.crmGap]);
  // Google has no campaigns in the list, so the Hub sends the whole period as its days
  assert.deepEqual(notes(readFor({ ...some, campaignRange: PERIOD }, some, some)), [["Campaigns", LAST7, "CRM read 24 Dec to 26 Dec only"]]);
  const with2 = (days: Json, google: Json) => { const ads = readFor({ ...some, campaignRange: days }, some, some); return { ...ads, campaigns: [{ ...ads.campaigns[0], platform: "google_ads" as const, id: "g1", ...google }, ...ads.campaigns] }; };
  assert.deepEqual(notes(with2(older, all)), [["Meta Ads campaigns", LAST7, "CRM read 24 Dec to 26 Dec only"], ["Google Ads campaigns", older, null]]);
  assert.deepEqual(notes(with2(older, crmRead("some", "2026-12-15")))[1], ["Google Ads campaigns", older, "CRM read 12 Dec to 15 Dec only"]);
  assert.deepEqual(notes(with2(LAST7, none)), [["Campaigns", LAST7, "CRM read 24 Dec to 26 Dec only"]], "one list for both: about every campaign in it");
});

test("a CRM read for one platform's leads only: the whole page uses the ad platforms' count, not a mix of two", () => {
  const o = buildOverview(readFor({ ...ZERO, ...crmRead("none") }, crmRead("some")), null);
  assert.deepEqual([o.total.crm, o.platforms.map((p) => p.crm), o.total.adLeads, o.total.costPerLead, o.total.crmGap], [null, [null, null], 20, 100, "CRM not read for these days"]);
});

test("this workspace's own ads: its leads are right here, whatever the Hub read", () => {
  for (const mark of [{ ...ZERO, ...crmRead("none") }, crmRead("some", "2026-12-25")]) {
    const o = buildOverview(readFor(mark, mark, mark), [lead({ createdAt: "2026-12-26 08:00:00", utm: { id: "111" } })] as never);
    assert.deepEqual([o.total.crm!.leads, o.total.costPerLead, o.total.crmGap], [1, 2000, null]);
    assert.deepEqual([o.campaigns[0].crm!.leads, o.campaigns[0].costPerLead, o.campaignLists[0].crmGap], [1, 300, null]);
  }
});

test("a Hub that doesn't say which days of the CRM were read: as before", () => {
  for (const mark of [{}, { crmDays: null }, { crmDays: "none" }, { crmDays: { read: "maybe" } }]) {
    const { total } = buildOverview(readFor(mark), null);
    assert.deepEqual([total.crm!.leads, total.costPerLead, total.crmGap], [10, 200, null]);
  }
  assert.equal(buildOverview(readFor({ crm: null, crmDays: null }), null).total.crmGap, null, "no CRM linked: nothing to read");
  assert.equal(buildOverview(readFor(crmRead("some", "yesterday")), null).total.crmGap, "CRM not fully read");
});

test("an answer that isn't the Hub's is refused", () => {
  for (const bad of [null, [], {}, { ...answer(A), clientId: "x" }, { ...answer(A), waiting: undefined }, { ...answer(A), range: { start: "2026-12-30", end: "2026-12-01" } }]) assert.equal(parseHubAds(bad), null);
});

test("connecting: checked before saving, admins only, and the key never comes back", async () => {
  assert.deepEqual((await send("admin", "GET", "overview")).body, { connected: false });
  assert.equal((await send("member", "PUT", "connection", { url, key: KEY[A] })).status, 403);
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
  const own = (await send("admin", "GET", "overview?days=30")).body, theirs = (await send("admin", "GET", `overview?days=30&client=${B}`)).body;
  assert.deepEqual([own.client, own.total.crm.leads], ["Own shop", 1]);
  assert.deepEqual([theirs.client, theirs.total.crm.leads], ["Client B", 4]);
  assert.equal(asked.at(-1)!.key, KEY[B]);
  assert.equal(own.approveAt, `${url}/inbox?tab=ads&client=${A}`, "ad changes are approved in the Hub");
  assert.ok(!JSON.stringify(own).includes("Private Name"));
  assert.equal((await send("admin", "GET", `overview?client=${CHANGE}`)).status, 404);
});

test("a lead's page: its campaign and cost, asking the Hub once for many leads", async () => {
  const id = (db.lead.findMany?.() ?? (await import("../lib/db")).getDb().prepare("SELECT id FROM Lead").all())[0].id;
  asked = [];
  const { cost } = (await send("admin", "GET", `lead?id=${id}`)).body;
  assert.deepEqual([cost.campaign, cost.amount, cost.per], ["Water", 300, "campaign"]);
  await send("admin", "GET", `lead?id=${id}`);
  assert.equal(asked.length, 1);
  assert.deepEqual((await send("admin", "GET", "lead?id=nobody")).body, { cost: null });
});

test("the page gets the Hub's marks, and stays connected when an ad account isn't", async () => {
  reply = { status: 200, body: { ...answer(A), ...NO_ACCOUNT, platforms: [{ ...answer(A).platforms[0], ...STOPPED }] } };
  const { body } = await send("admin", "GET", "overview");
  reply = null;
  assert.equal(body.connected, true, "the Hub's own `connected` is about ad accounts");
  assert.deepEqual([body.accounts, body.total.spend, body.total.gap, body.platforms[0].gap], [NO_ACCOUNT.connected, null, "Not connected", "Not connected"]);
});

test("ad spend is for admins, and needs the CRM", async () => {
  for (const p of ["overview", "connection", "lead?id=x"]) assert.equal((await send("member", "GET", p)).status, 403, p);
  db.settings.set("modules.enabled", JSON.stringify(["core", "invoice"]));
  assert.equal((await send("admin", "GET", "overview")).status, 404);
  db.settings.set("modules.enabled", JSON.stringify(["core", "crm"]));
});

test("when the Hub fails, people get told why", async () => {
  for (const [status, says] of [[401, /no longer accepts/], [404, /need an update/], [500, /had a problem/]] as const) { reply = { status, body: {} }; assert.match((await send("admin", "GET", "overview")).body.error, says); }
  reply = { status: 401, body: {} };
  const r = await send("admin", "GET", "overview");
  assert.equal(r.status, 502);
  assert.equal(r.body.clients.length, 2, "the selector still works when one client's key is broken");
  reply = null;
});

test("removing a client leaves the others", async () => {
  assert.deepEqual((await send("admin", "DELETE", `connection?client=${A}`)).body.clients.map((c: Json) => c.id), [B]);
});
