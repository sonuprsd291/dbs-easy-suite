/**
 * Read-only lead feed for the DBS Marketing Hub (GET /api/marketing/leads).
 *
 * The Hub uses it to show which campaign, ad, keyword or post brought each lead and which of them became
 * paying customers. It carries NO personal data: no names, phone numbers, emails, addresses, IPs, notes
 * or chat text. Click IDs are reported only as present/absent.
 */
import crypto from "crypto";
import db, { getDb } from "@/lib/db";

export const FEED_PAGE = 500;

type Row = Record<string, unknown>;
export type FeedLead = {
  id: string; createdAt: string; updatedAt: string; stageChangedAt: string | null;
  source: string | null; formName: string | null;
  stage: { name: string; type: "open" | "won" | "lost" };
  value: number;
  utm: { source: string | null; medium: string | null; campaign: string | null; content: string | null; term: string | null; id: string | null };
  ad: { group: string | null; groupId: string | null; name: string | null; id: string | null; placement: string | null; network: string | null; device: string | null; matchType: string | null; headline: string | null };
  clicks: { google: boolean; meta: boolean; microsoft: boolean; tiktok: boolean; whatsappAd: boolean };
  landingPath: string | null;
  /** Host of the page the visitor came from (e.g. www.google.com) */
  referrerHost: string | null;
  invoiced: number; paid: number;
};

const s = (v: unknown, max = 200): string | null => {
  if (v === null || v === undefined) return null;
  const t = String(v).trim();
  return t ? t.slice(0, max) : null;
};

/** Landing page without its query string or fragment (those can carry personal data). */
export function landingPath(url: unknown): string | null {
  const u = s(url, 2000);
  if (!u) return null;
  try { const p = new URL(u); return (p.host + p.pathname).slice(0, 300); } catch { return u.split(/[?#]/)[0].slice(0, 300) || null; }
}

/** Just the host of a referrer URL. */
export function hostOf(url: unknown): string | null {
  const u = s(url, 2000);
  if (!u) return null;
  try { return new URL(u).host.toLowerCase().slice(0, 120) || null; } catch { return null; }
}

function extraOf(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "string" || !raw) return {};
  try { const v = JSON.parse(raw); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
}

/** One database row → the safe shape sent to the Hub. */
export function toFeedLead(r: Row): FeedLead {
  const x = extraOf(r.extra);
  const type = r.stageType === "won" || r.stageType === "lost" ? r.stageType : "open";
  return {
    id: String(r.id),
    createdAt: String(r.createdAt),
    updatedAt: String(r.updatedAt),
    stageChangedAt: s(r.stageChangedAt),
    source: s(r.source, 60),
    formName: s(r.formName, 120),
    stage: { name: s(r.stageName, 80) ?? "", type },
    value: Number(r.value) || 0,
    utm: { source: s(r.utmSource), medium: s(r.utmMedium), campaign: s(r.utmCampaign), content: s(r.utmContent), term: s(r.utmTerm), id: s(r.utmId, 60) },
    ad: {
      group: s(r.adGroup), groupId: s(r.adGroupId, 60), name: s(r.ad), id: s(r.adId ?? x.ad_id, 60),
      placement: s(r.placement, 80), network: s(r.network, 40), device: s(r.device, 40), matchType: s(r.matchType, 20),
      headline: s(x.ad_headline),
    },
    clicks: {
      google: !!(r.gclid || r.gbraid || r.wbraid),
      meta: !!(r.fbclid || r.fbc),
      microsoft: !!r.msclkid,
      tiktok: !!r.ttclid,
      whatsappAd: !!x.ctwa_clid,
    },
    landingPath: landingPath(r.landingPage),
    referrerHost: hostOf(r.referrer),
    invoiced: Math.round(Number(r.invoiced) || 0) / 100,
    paid: Math.round(Number(r.paid) || 0) / 100,
  };
}

/**
 * Leads created at or after `since`, oldest first, in pages of FEED_PAGE. The Hub re-reads the whole window
 * on every sync, so stage moves and payments on older leads are always picked up.
 * `after` is the cursor from the previous page ("createdAt|id").
 */
export function leadFeed(since: string | null, after: string | null): { leads: FeedLead[]; next: string | null } {
  const db = getDb();
  const cols = new Set((db.prepare("PRAGMA table_info(Lead)").all() as { name: string }[]).map((c) => c.name));
  const pick = (c: string) => (cols.has(c) ? `l.${c}` : `NULL AS ${c}`);
  const hasInvoices = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='Invoice'").get();
  const money = hasInvoices
    ? `(SELECT COALESCE(SUM(i.total),0) FROM Invoice i WHERE i.leadId = l.id AND i.type = 'invoice' AND i.status NOT IN ('draft','cancelled')) AS invoiced,
       (SELECT COALESCE(SUM(i.paid),0) FROM Invoice i WHERE i.leadId = l.id AND i.type = 'invoice' AND i.status NOT IN ('draft','cancelled')) AS paid`
    : "0 AS invoiced, 0 AS paid";

  const where: string[] = [];
  const args: unknown[] = [];
  if (since) { where.push("l.createdAt >= ?"); args.push(since); }
  if (after) {
    const [u, id] = after.split("|");
    where.push("(l.createdAt > ? OR (l.createdAt = ? AND l.id > ?))");
    args.push(u, u, id ?? "");
  }
  const fields = ["id", "createdAt", "updatedAt", "stageChangedAt", "source", "formName", "value", "utmSource", "utmMedium", "utmCampaign", "utmContent", "utmTerm", "utmId",
    "adGroup", "adGroupId", "ad", "adId", "placement", "network", "device", "matchType", "gclid", "gbraid", "wbraid", "fbclid", "fbc", "msclkid", "ttclid", "landingPage", "referrer", "extra"];
  const rows = db.prepare(
    `SELECT ${fields.map(pick).join(", ")}, s.name AS stageName, s.type AS stageType, ${money}
     FROM Lead l LEFT JOIN Stage s ON s.id = l.stageId
     ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY l.createdAt, l.id LIMIT ${FEED_PAGE + 1}`,
  ).all(...args) as Row[];
  const more = rows.length > FEED_PAGE;
  const page = rows.slice(0, FEED_PAGE).map(toFeedLead);
  const last = page[page.length - 1];
  return { leads: page, next: more && last ? `${last.createdAt}|${last.id}` : null };
}

// ── Marketing Hub key: read-only access to this feed only (separate from AI assistant tokens) ──
const KEY_SETTING = "marketing.feedKeyHash";
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

/** Makes a new key (the old one stops working). Only its hash is stored; the key is shown once. */
export function createMarketingKey(): string {
  const key = `dbs_mh_${crypto.randomBytes(24).toString("base64url")}`;
  db.settings.set(KEY_SETTING, sha(key));
  db.settings.set("marketing.feedKeyCreatedAt", new Date().toISOString());
  return key;
}
export function revokeMarketingKey() { db.settings.delete(KEY_SETTING); db.settings.delete("marketing.feedKeyCreatedAt"); }
export function marketingKeyInfo(): { exists: boolean; createdAt: string | null } {
  return { exists: !!db.settings.get(KEY_SETTING), createdAt: db.settings.get("marketing.feedKeyCreatedAt") ?? null };
}
export function marketingKeyMatches(given: string | null | undefined): boolean {
  const saved = db.settings.get(KEY_SETTING);
  if (!given || !saved || !given.startsWith("dbs_mh_") || given.length > 120) return false;
  const a = Buffer.from(sha(given)), b = Buffer.from(saved);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
