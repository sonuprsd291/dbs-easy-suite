/**
 * The CRM's Ads tab: pure rules, no database and no network. What the Marketing Hub sends, checked field by field, and how
 * ad spend is matched with the CRM's leads.
 *
 * Paths and ids say "paid", not "ads": ad blockers stop addresses like /ads/ and /api/ads/.
 */
import type { FeedLead } from "@/lib/marketing-feed";

export type Platform = "google_ads" | "meta";
export const PLATFORMS: Platform[] = ["google_ads", "meta"];
export const PLATFORM_LABEL: Record<Platform, string> = { google_ads: "Google Ads", meta: "Meta Ads" };
export type Range = { start: string; end: string };

export type Result = { leads: number; won: number; wonValue: number };
/** Which of the days behind a `crm` count the Hub read that CRM for. `from`, `to`: the first and the last day it was read for. */
export type CrmDays = { read: "all" | "some" | "none"; from: string | null; to: string | null };
export type HubCampaign = { id: string; platform: Platform; name: string; status: string | null; spend: number; clicks: number; leads: number; crm: Result | null; crmDays: CrmDays | null };
export type HubChange = { id: string; platform: string; action: string; title: string; reason: string; status: string; error: string | null; createdAt: string | null };
export type HubAds = {
  clientId: string; client: string; currency: string; range: Range; syncedAt: string | null; canApprove: boolean;
  /** Whether the Hub has an ad account for each: tells "not connected" from "no data". */
  accounts: Record<Platform, boolean>;
  /** `hasData`, `hadData`: whether the ad account sent anything for `range`, and for as many days before it. If not, the zeros beside it mean "unknown".
   *  `prevSpend`: null when there is nothing to compare with.
   *  `crm`: what the client's own CRM made of the leads, as the Hub knows it; null when the Hub has no CRM for them, or read it for none of these days. `crmDays`: null when there is no CRM, or the Hub doesn't say.
   *  `campaignRange`: campaign figures can cover other dates than `range` (the Hub keeps the last 7 days per campaign). */
  platforms: { platform: Platform; hasData: boolean; hadData: boolean; spend: number; prevSpend: number | null; clicks: number; impressions: number; leads: number; crm: Result | null; crmDays: CrmDays | null; campaignRange: Range }[];
  campaigns: HubCampaign[];
  waiting: HubChange[]; recent: HubChange[];
};

const DAY = /^\d{4}-\d{2}-\d{2}$/, READ = ["all", "some", "none"] as const;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max).map(obj) : []);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const amount = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const isPlatform = (v: unknown): v is Platform => PLATFORMS.includes(v as Platform);
const rangeOf = (v: unknown): Range | null => { const o = obj(v), start = text(o.start, 10), end = text(o.end, 10); return DAY.test(start) && DAY.test(end) && start <= end ? { start, end } : null; };
const result = (v: unknown): Result | null => { if (!v || typeof v !== "object") return null; const o = obj(v); return { leads: amount(o.leads), won: amount(o.won), wonValue: amount(o.wonValue) }; };
const change = (o: Record<string, unknown>): HubChange => ({
  id: text(o.id, 60), platform: text(o.platform, 30), action: text(o.action, 40), title: text(o.title, 300), reason: text(o.reason, 2000),
  status: text(o.status, 30), error: text(o.error, 500) || null, createdAt: text(o.createdAt, 40) || null,
});
export const CHANGE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A CRM count with the days it was read for. For a CRM it didn't read the Hub sends 0 leads and says so beside it: that is no count. */
function crmCount(v: Record<string, unknown>): { crm: Result | null; crmDays: CrmDays | null } {
  const o = obj(v.crmDays), read = READ.find((r) => r === o.read), day = (d: unknown) => (DAY.test(text(d, 10)) ? text(d, 10) : null);
  return { crm: read === "none" ? null : result(v.crm), crmDays: read ? { read, from: day(o.from), to: day(o.to) } : null };
}

/** The Hub's answer in the shape above, or null when it isn't one. Unknown fields are dropped. An older Hub doesn't say what is missing: then nothing is. */
export function parseHubAds(raw: unknown): HubAds | null {
  const o = obj(raw), range = rangeOf(o.range), linked = obj(o.connected);
  const clientId = text(o.clientId, 60);
  if (!range || !CHANGE_ID.test(clientId) || !Array.isArray(o.platforms) || !Array.isArray(o.campaigns) || !Array.isArray(o.waiting)) return null;
  const currency = text(o.currency, 3).toUpperCase();
  return {
    clientId, client: text(o.client, 120) || "Client", currency: /^[A-Z]{3}$/.test(currency) ? currency : "INR", range, syncedAt: text(o.syncedAt, 40) || null, canApprove: o.canApprove === true,
    accounts: { google_ads: linked.google_ads !== false, meta: linked.meta !== false },
    platforms: list(o.platforms, 10).filter((p) => isPlatform(p.platform)).map((p) => ({
      platform: p.platform as Platform, hasData: p.hasData !== false, hadData: p.hadData !== false, spend: amount(p.spend), prevSpend: typeof p.prevSpend === "number" ? amount(p.prevSpend) : null,
      clicks: amount(p.clicks), impressions: amount(p.impressions), leads: amount(p.leads), ...crmCount(p), campaignRange: rangeOf(p.campaignRange) ?? range,
    })),
    campaigns: list(o.campaigns, 200).filter((c) => isPlatform(c.platform)).map((c) => ({
      id: text(c.id, 60), platform: c.platform as Platform, name: text(c.name, 300) || "Unnamed campaign", status: text(c.status, 40) || null,
      spend: amount(c.spend), clicks: amount(c.clicks), leads: amount(c.leads), ...crmCount(c),
    })),
    waiting: list(o.waiting, 50).map(change).filter((c) => CHANGE_ID.test(c.id)),
    recent: list(o.recent, 20).map(change).filter((c) => CHANGE_ID.test(c.id)),
  };
}

type LeadSource = Pick<FeedLead, "source" | "utm" | "clicks">;
const lc = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
const PAID_MEDIUM = /^(cpc|ppc|paid|paid[-_ ]?(ad|ads|social|search)|cpm|display|instant[-_]form|lead[-_]?ad|click[-_]to[-_]whatsapp|ad|ads|sponsored)$/;

/**
 * Which ad platform brought a lead, or null when ads didn't. Same rules as the Marketing Hub (lib/crm-attribution-math.ts
 * there), so both show the same number of leads: UTM tags first, then click ids, then where the CRM got it.
 */
export function platformOf(l: LeadSource): Platform | null {
  const src = lc(l.utm.source), med = lc(l.utm.medium), origin = lc(l.source);
  if (med === "click-to-whatsapp" || l.clicks.whatsappAd) return "meta";
  if (src === "indiamart" || origin === "indiamart") return null;
  const paid = PAID_MEDIUM.test(med);
  if (/^(google|adwords|gads|youtube)$/.test(src) && (paid || l.clicks.google)) return "google_ads";
  if (/^(facebook|fb|ig|instagram|meta|messenger|an)$/.test(src) && (paid || med === "")) return origin === "meta" || paid ? "meta" : null;
  if (/^(bing|microsoft)$/.test(src) && (paid || l.clicks.microsoft)) return null;
  if (/^(organic|seo|email|e-mail|newsletter|social|organic[-_]social|organic-lead-form)$/.test(med) || src) return null;
  if (l.clicks.google) return "google_ads";
  if (l.clicks.microsoft) return null;
  if (origin === "meta") return "meta";
  if (l.clicks.meta) return null; // Facebook adds fbclid to every link, paid or not
  return origin === "google" ? "google_ads" : null;
}

export type Lead = Pick<FeedLead, "id" | "createdAt" | "source" | "utm" | "clicks" | "stage" | "value" | "invoiced">;
const none = (): Result => ({ leads: 0, won: 0, wonValue: 0 });
const add = (r: Result, l: Lead) => { r.leads++; if (l.stage.type === "won") { r.won++; r.wonValue += l.invoiced || l.value; } };

/** The day in India of a stored time ("2026-12-01 20:00:00" is UTC) */
export function dayInIndia(at: string): string {
  const t = Date.parse(/[TZ]/.test(at) ? at : at.replace(" ", "T") + "Z");
  return Number.isNaN(t) ? "" : new Date(t + 330 * 60_000).toISOString().slice(0, 10);
}
const inside = (l: Lead, r: Range) => { const d = dayInIndia(l.createdAt); return d >= r.start && d <= r.end; };

const cost = (spend: number | null, n: number | null) => (spend !== null && n ? spend / n : null);
/** Cost per lead and per sale from the CRM's own count; with no CRM, from the ad platform's. Null when the spend isn't known or there are none, and
 *  for a CRM that was read for some of the days only (`partly`): the spend covers all of them. */
const costs = (spend: number | null, adLeads: number | null, crm: Result | null, partly: boolean) => ({ costPerLead: crm && partly ? null : cost(spend, crm ? crm.leads : adLeads), costPerSale: crm && !partly ? cost(spend, crm.won) : null });

export type AdsOverview = ReturnType<typeof buildOverview>;

/** Which campaign a lead came from: by its id, else by a name only one campaign has. */
function campaignFinder(hub: HubAds) {
  // Two campaigns can share a name: then a name alone doesn't say which one brought the lead
  const names = new Map<string, HubCampaign | null>();
  for (const c of hub.campaigns) { const k = `${c.platform}|${lc(c.name)}`; names.set(k, names.has(k) ? null : c); }
  const ids = new Map(hub.campaigns.filter((c) => c.id).map((c) => [`${c.platform}|${c.id}`, c]));
  return (l: Lead, p: Platform): HubCampaign | null => {
    const name = l.utm.campaign?.trim() ?? "";
    return ids.get(`${p}|${l.utm.id ?? ""}`) ?? ids.get(`${p}|${name}`) ?? names.get(`${p}|${lc(name)}`) ?? null;
  };
}

/** Why there are no figures, in the Marketing Hub's words. */
const why = (connected: boolean) => (connected ? "No data in this period" : "Not connected");
/**
 * In place of how spend changed: why none is known or, with Google and Meta added up, which of them has no data in one of the two
 * periods. One that stopped goes before one that started. The same words and order as in the Marketing Hub (gapNote there).
 */
function spendGap({ platforms, accounts }: HubAds): string | null {
  if (!platforms.some((p) => p.hasData)) return why(PLATFORMS.some((p) => accounts[p]));
  const gap = platforms.some((p) => p.hadData) && (platforms.find((p) => !p.hasData && p.hadData) ?? platforms.find((p) => p.hasData && !p.hadData));
  if (!gap) return null;
  const name = PLATFORM_LABEL[gap.platform];
  return gap.hasData ? `No earlier data for ${name}` : accounts[gap.platform] ? `No data for ${name}` : `${name} not connected`;
}

/** For a CRM that wasn't read for every day: which days its count covers, or why there is none. */
function crmGap(d: CrmDays, r: Range): string {
  if (d.read === "none") return "CRM not read for these days";
  const start = d.from && d.from > r.start ? d.from : r.start, end = d.to && d.to < r.end ? d.to : r.end;
  const day = (v: string) => new Date(`${v}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  // Linked again and not read since: the leads from before are known, but no day is complete
  return d.to && start <= end ? `CRM read ${day(start)} to ${day(end)} only` : "CRM not fully read";
}

/**
 * Hub spend beside CRM results. `leads`: this workspace's own leads, when these are its own ads. Null for another client's
 * ads: then the Hub's figures from that client's CRM are used. Spend and the ad platform's own leads are null, never 0, when the ad
 * account sent nothing; `gap` says why.
 */
export function buildOverview(hub: HubAds, leads: Lead[] | null) {
  const byPlatform: Record<Platform, Result> = { google_ads: none(), meta: none() }, byCampaign = new Map<HubCampaign, Result>(hub.campaigns.map((c) => [c, none()]));
  const campaignOf = campaignFinder(hub);
  const windows = new Map(hub.platforms.map((p) => [p.platform, p.campaignRange])), daysOf = (p: Platform) => windows.get(p) ?? hub.range;
  for (const l of leads ?? []) {
    const p = platformOf(l);
    if (!p) continue;
    if (inside(l, hub.range)) add(byPlatform[p], l);
    if (!inside(l, daysOf(p))) continue;
    const c = campaignOf(l, p);
    if (c) add(byCampaign.get(c)!, l);
  }
  // Which days the Hub read matters for another client's CRM only: this workspace's own leads are right here
  const partly = (x: { crmDays: CrmDays | null }) => !leads && x.crmDays?.read === "some";
  const crmNote = (shown: { crm: Result | null; crmDays: CrmDays | null }[], r: Range) => {
    const x = leads ? null : shown.find((s) => s.crm && partly(s)) ?? shown.find((s) => s.crmDays?.read === "none");
    return x ? crmGap(x.crmDays!, r) : null;
  };
  // Without a CRM count for one platform, both show the ad platform's own: never a mix of the two
  const counted = hub.platforms.every((p) => p.crm);
  const platforms = hub.platforms.map((p) => {
    const crm = leads ? byPlatform[p.platform] : counted ? p.crm : null, spend = p.hasData ? p.spend : null, adLeads = p.hasData ? p.leads : null;
    return { ...p, label: PLATFORM_LABEL[p.platform], spend, leads: adLeads, crm, gap: p.hasData ? null : why(hub.accounts[p.platform]), ...costs(spend, adLeads, crm, partly(p)) };
  });
  const sum = (list: typeof platforms, f: (p: (typeof platforms)[number]) => number) => list.reduce((n, p) => n + f(p), 0);
  const inCrm = (list: typeof platforms): Result | null => (list.length && list.every((p) => p.crm) ? { leads: sum(list, (p) => p.crm!.leads), won: sum(list, (p) => p.crm!.won), wonValue: sum(list, (p) => p.crm!.wonValue) } : null);
  // A lead whose platform sent no spend can't be priced: counted in the cost per lead, it would make the others look cheaper
  const sent = platforms.filter((p) => p.hasData), spend = sent.length ? sum(sent, (p) => p.spend!) : null, adLeads = sent.length ? sum(sent, (p) => p.leads!) : null;
  const prevSpend = platforms.length && platforms.every((p) => p.prevSpend !== null) ? sum(platforms, (p) => p.prevSpend!) : null;
  // Leads that reached the CRM without saying which campaign sent them: "0 leads" beside every campaign would be wrong,
  // so that platform's campaigns show the ad platform's own count
  const crmOf = (c: HubCampaign) => (leads ? byCampaign.get(c)! : c.crm);
  const named = new Set(hub.campaigns.filter((c) => crmOf(c)?.leads).map((c) => c.platform));
  const unnamed = new Set(platforms.filter((p) => p.crm?.leads && !named.has(p.platform)).map((p) => p.platform));
  const campaigns = hub.campaigns.map((c) => { const r = unnamed.has(c.platform) ? null : crmOf(c); return { ...c, crm: r, ...costs(c.spend, c.leads, r, partly(c)) }; }).sort((a, b) => daysOf(b.platform).end.localeCompare(daysOf(a.platform).end) || b.spend - a.spend);
  // Campaigns stand under the days their own figures cover: in one list while those are the same, else in one per platform, newest first.
  // A platform without campaigns has no say: the Hub sends the whole period as its days
  const listed = [...new Set(campaigns.map((c) => c.platform))], split = new Set(listed.map((p) => `${daysOf(p).start} ${daysOf(p).end}`)).size > 1;
  const campaignLists = (split ? listed : listed.slice(0, 1)).map((p) => ({
    platform: split ? p : null, label: split ? `${PLATFORM_LABEL[p]} campaigns` : "Campaigns", range: daysOf(p),
    crmGap: crmNote(split ? campaigns.filter((c) => c.platform === p) : campaigns, daysOf(p)),
  }));
  return {
    client: hub.client, currency: hub.currency, range: hub.range, syncedAt: hub.syncedAt, accounts: hub.accounts,
    total: { spend, prevSpend, adLeads, crm: inCrm(platforms), gap: spendGap(hub), crmGap: crmNote(platforms, hub.range), ...costs(spend, adLeads, inCrm(sent), platforms.some(partly)) },
    platforms, campaigns, campaignLists,
    waiting: hub.waiting, recent: hub.recent,
  };
}

/** The last `days` days ending yesterday (ad platforms finish a day after it ends), India time. */
export function lastDays(days: number, now = Date.now()): Range {
  const d = (n: number) => new Date(now + 330 * 60_000 - n * 864e5).toISOString().slice(0, 10);
  return { start: d(days), end: d(1) };
}

/** The 30 days around a day, ending yesterday at the latest: enough leads for a fair average. */
export function around(day: string, now = Date.now()): Range {
  const shift = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const last = lastDays(1, now).end, mid = shift(day, 15), end = mid < last ? mid : last;
  return { start: shift(end, -29), end };
}

export type LeadCost = { campaign: string | null; platform: string; amount: number | null; currency: string; per: "campaign" | "platform"; range: Range };
/**
 * About what one lead cost. The campaign's own cost per lead when its spend covers the day the lead came in; otherwise
 * the platform's average over `hub.range` (the Hub keeps campaign spend for recent days only).
 */
export function leadCost(hub: HubAds, leads: Lead[], lead: Lead): LeadCost | null {
  const p = platformOf(lead);
  if (!p) return null;
  const o = buildOverview(hub, leads), found = campaignFinder(hub)(lead, p), plat = o.platforms.find((x) => x.platform === p);
  const base = { campaign: found?.name ?? (lead.utm.campaign?.trim() || null), platform: PLATFORM_LABEL[p], currency: hub.currency };
  const c = found && o.campaigns.find((x) => x.id === found.id && x.platform === p && x.name === found.name);
  if (c?.crm?.leads && c.spend > 0 && plat && inside(lead, plat.campaignRange)) return { ...base, amount: c.costPerLead, per: "campaign", range: plat.campaignRange };
  return { ...base, amount: plat?.spend ? plat.costPerLead : null, per: "platform", range: hub.range };
}
