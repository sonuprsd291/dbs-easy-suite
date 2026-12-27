/**
 * Inbound lead normalisation — turns a submission from any website form
 * (Gravity Forms, Elementor, CF7, custom code, Zapier…) into a CRM lead.
 *
 * Field names are matched loosely: "UTM Source", "utm-source" and "utm_source"
 * all map to utmSource. Anything we don't recognise is kept in `extra` (JSON).
 */
import type { NextRequest } from "next/server";
import type { LeadTrackingColumn } from "./db";

type LeadField =
  | "name" | "company" | "phone" | "email" | "notes" | "value"
  | "utmSource" | "utmMedium" | "utmCampaign" | "utmContent" | "utmTerm" | "fbclid" | "gclid"
  | Exclude<LeadTrackingColumn, "extra" | "firstTouch" | "custom">;

/** Canonical field → accepted (normalised) input keys. */
const ALIASES: Record<LeadField, string[]> = {
  name: ["name", "full_name", "fullname", "your_name", "contact_name"],
  firstName: ["first_name", "firstname", "fname", "fn", "given_name", "name_first"],
  lastName: ["last_name", "lastname", "lname", "ln", "surname", "family_name", "name_last"],
  email: ["email", "email_address", "your_email", "e_mail", "em"],
  phone: ["phone", "phone_number", "mobile", "mobile_number", "tel", "telephone", "whatsapp", "contact_number", "your_phone", "ph"],
  company: ["company", "company_name", "business", "business_name", "organization", "organisation"],
  notes: ["message", "notes", "comments", "comment", "your_message", "enquiry", "inquiry", "requirement", "description"],
  value: ["value", "deal_value", "lead_value"],
  address: ["address", "street_address", "street", "address_line_1", "address_line1", "full_address", "your_address", "delivery_address", "postal_address"],
  city: ["city", "ct", "town"],
  state: ["state", "st", "region", "province"],
  zip: ["zip", "zp", "zipcode", "zip_code", "postal_code", "postcode", "pincode", "pin_code"],
  country: ["country", "country_code"],

  utmSource: ["utm_source"],
  utmMedium: ["utm_medium"],
  utmCampaign: ["utm_campaign", "campaign", "campaign_name"],
  utmContent: ["utm_content"],
  utmTerm: ["utm_term", "keyword", "search_term"],
  utmId: ["utm_id", "campaign_id", "campaignid"],
  adGroup: ["utm_adgroup", "adgroup", "ad_group", "utm_adset", "adset", "adset_name", "ad_set"],
  adGroupId: ["adgroup_id", "adgroupid", "adset_id", "adsetid"],
  ad: ["utm_ad", "ad", "ad_name", "utm_creative", "creative_name"],
  adId: ["ad_id", "adid", "creative", "creative_id", "creativeid"],
  placement: ["placement", "site_source_name", "utm_placement"],
  network: ["network", "utm_network"],
  device: ["device", "utm_device"],
  matchType: ["matchtype", "match_type"],

  gclid: ["gclid"],
  gbraid: ["gbraid"],
  wbraid: ["wbraid"],
  fbclid: ["fbclid"],
  fbc: ["fbc", "_fbc"],
  fbp: ["fbp", "_fbp"],
  ttclid: ["ttclid"],
  msclkid: ["msclkid"],
  gaClientId: ["ga_client_id"],
  gaSessionId: ["ga_session_id"],

  landingPage: ["landing_page", "landing_page_url", "page_url", "source_url", "url", "event_source_url"],
  referrer: ["referrer", "referer", "http_referer"],
  userAgent: ["user_agent", "useragent", "client_user_agent"],
  clientIp: ["client_ip", "ip", "ip_address", "client_ip_address"],
  pixelEventId: ["event_id", "pixel_event_id", "eventid"],
  formName: ["form_name", "form", "form_title", "form_id"],
};

/** Unknown form fields kept on the lead (public forms can send anything, so bound what is stored) */
const MAX_EXTRA_KEYS = 50;

const KEY_TO_FIELD = new Map<string, LeadField>();
for (const [field, keys] of Object.entries(ALIASES) as [LeadField, string[]][]) {
  for (const k of keys) KEY_TO_FIELD.set(k, field);
}

/** Keys that are pure noise from form plugins / anti-spam. */
const IGNORE = /^(_?wp|_?wpnonce|g-recaptcha|recaptcha|cf-turnstile|h-captcha|is_submit|gform_|state_\d|_hp|honeypot|submit|action|key|api_key|first_touch|source)$/;

const normKey = (k: string) =>
  k.trim().toLowerCase().replace(/[\s\-.\[\]()]+/g, "_").replace(/^_+|_+$/g, "");

const squash = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Finds the CRM custom field a form question belongs to. Tries the exact key/label, then ignores all
 * punctuation and spacing, then allows a long question that Meta (or a form plugin) has cut short.
 */
export function matchCustomField(name: string, fields: { key: string; label: string }[]): string | undefined {
  const n = normKey(name), q = squash(name);
  if (!q) return undefined;
  for (const cf of fields) if (normKey(cf.key) === n || normKey(cf.label) === n) return cf.key;
  for (const cf of fields) if (squash(cf.key) === q || squash(cf.label) === q) return cf.key;
  if (q.length >= 15) {
    const hits = fields.filter((cf) => { const l = squash(cf.label); return l.length >= 15 && (l.startsWith(q) || q.startsWith(l)); });
    if (hits.length === 1) return hits[0].key;
  }
  return undefined;
}

/** Read JSON, urlencoded, multipart, or JSON-in-text (sendBeacon) bodies. */
export async function readBody(req: NextRequest): Promise<Record<string, unknown>> {
  const ct = req.headers.get("content-type") || "";
  if (ct.includes("multipart/form-data") || ct.includes("application/x-www-form-urlencoded")) {
    const fd = await req.formData();
    const out: Record<string, unknown> = {};
    fd.forEach((v, k) => { if (typeof v === "string") out[k] = v; });
    return out;
  }
  const text = await req.text();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return Object.fromEntries(new URLSearchParams(text));
  }
}

/** Flatten one level of nesting (e.g. { tracking: {...}, fields: {...} }) and stringify values. */
function flatten(raw: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  const put = (k: string, v: unknown) => {
    if (v === null || v === undefined) return;
    if (Array.isArray(v)) v = v.filter((x) => x !== null && x !== "").join(", ");
    if (typeof v === "object") return;
    const s = String(v).trim();
    if (s && s.length <= 5000) out[k] = s;
  };
  for (const [k, v] of Object.entries(raw)) {
    if (v && typeof v === "object" && !Array.isArray(v) && k !== "first_touch" && k !== "firstTouch") {
      for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) put(k2, v2);
    } else if (k === "first_touch" || k === "firstTouch") {
      out.first_touch = typeof v === "string" ? v : JSON.stringify(v);
    } else {
      put(k, v);
    }
  }
  return out;
}

function inferSource(f: Partial<Record<LeadField, string>>): string {
  const src = (f.utmSource || "").toLowerCase();
  // An explicit UTM source wins; click IDs decide only when there isn't one
  if (/^(facebook|fb|ig|instagram|meta|an|msg|messenger)$/.test(src)) return "meta";
  if (/^(google|adwords|youtube|gads)$/.test(src)) return "google";
  if (src) return "form";
  if (f.gclid || f.gbraid || f.wbraid) return "google";
  if (f.fbclid || f.fbc) return "meta";
  return "form";
}

export type NormalisedLead = ReturnType<typeof normaliseInbound>;

/**
 * @param ctx  values from the HTTP request, used only when the payload doesn't carry them
 *             (browser submissions). Server-to-server senders should pass the visitor's IP/UA.
 */
export function normaliseInbound(
  raw: Record<string, unknown>,
  ctx: { ip?: string | null; userAgent?: string | null; referer?: string | null } = {},
  customFields: { key: string; label: string }[] = []
) {
  // CRM custom fields match by their key or their label ("Website or Instagram Link")
  const custom: Record<string, string> = {};

  // Explicit { custom: { key|label: value } } object (sent by the WordPress plugin)
  const explicit = raw.custom && typeof raw.custom === "object" && !Array.isArray(raw.custom) ? (raw.custom as Record<string, unknown>) : null;
  const { custom: _c, ...rest0 } = raw;
  void _c;
  if (explicit) {
    for (const [k, v] of Object.entries(explicit)) {
      const key = matchCustomField(k, customFields);
      if (key && v !== null && v !== undefined && String(v).trim()) custom[key] = String(v).trim().slice(0, 5000);
    }
  }

  const flat = flatten(rest0);
  const f: Partial<Record<LeadField, string>> = {};
  const extra: Record<string, string> = {};

  for (const [k, v] of Object.entries(flat)) {
    const nk = normKey(k);
    const field = KEY_TO_FIELD.get(nk) ?? KEY_TO_FIELD.get(nk.replace(/^(input_|field_|form_fields_|your_)/, ""));
    if (field) {
      if (!f[field]) f[field] = v;
    } else if (nk === "first_touch") {
      // handled below
    } else if (matchCustomField(k, customFields)) {
      const key = matchCustomField(k, customFields)!;
      if (!custom[key]) custom[key] = v;
    } else if (!IGNORE.test(nk) && !/^input_\d+(_\d+)?$/.test(nk) && Object.keys(extra).length < MAX_EXTRA_KEYS) {
      extra[k.slice(0, 100)] = v;
    }
  }

  if (!f.firstName && !f.lastName && f.name) {
    const parts = f.name.split(/\s+/);
    if (parts.length > 1) {
      f.firstName = parts[0];
      f.lastName = parts.slice(1).join(" ");
    }
  }
  const name = f.name || [f.firstName, f.lastName].filter(Boolean).join(" ") || f.email || f.phone || "";

  // Build fbc from fbclid if the browser cookie wasn't sent
  if (!f.fbc && f.fbclid) f.fbc = `fb.1.${Date.now()}.${f.fbclid}`;

  // Accept the bare client ID or the whole _ga cookie (GA1.1.123.456); drop anything else
  if (f.gaClientId) f.gaClientId = f.gaClientId.match(/(?:^|\.)(\d+\.\d+)$/)?.[1];
  if (f.gaSessionId && !/^\d{9,11}$/.test(f.gaSessionId)) f.gaSessionId = undefined;

  let firstTouch: string | null = null;
  if (flat.first_touch) {
    try { firstTouch = JSON.stringify(JSON.parse(flat.first_touch)); } catch { firstTouch = null; }
  }

  const value = f.value ? Number(String(f.value).replace(/[^\d.]/g, "")) || 0 : 0;
  const { value: _v, name: _n, ...rest } = f;
  void _v; void _n;

  return {
    name,
    value,
    source: typeof raw.source === "string" && /^(meta|google|whatsapp|form|manual)$/.test(raw.source) ? raw.source : inferSource(f),
    ...rest,
    clientIp: f.clientIp || ctx.ip || null,
    userAgent: f.userAgent || ctx.userAgent || null,
    landingPage: f.landingPage || ctx.referer || null,
    firstTouch,
    extra: Object.keys(extra).length ? JSON.stringify(extra) : null,
    custom: Object.keys(custom).length ? JSON.stringify(custom) : null,
    honeypot: !!(flat._hp || flat.honeypot),
  };
}

/** Turns a label into a field key: "Website or Instagram Link" → "website_or_instagram_link". */
export function toFieldKey(label: string): string {
  return normKey(label).replace(/[^a-z0-9_]/g, "").replace(/_+/g, "_").slice(0, 60);
}

/** Dropdown options: trimmed, unique, max 100. */
export function cleanOptions(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.map((o) => String(o).trim()).filter(Boolean))].slice(0, 100);
}

/** Keys a custom field can't use because a built-in field already owns them. */
export function isReservedKey(key: string): boolean {
  const nk = normKey(key);
  return KEY_TO_FIELD.has(nk) || IGNORE.test(nk) || ["first_touch", "custom", "extra", "source", "id"].includes(nk);
}

/** Field reference shown in Settings so site owners know what to send. */
export const INBOUND_FIELD_DOCS: { group: string; keys: string[] }[] = [
  { group: "Contact", keys: ["name", "first_name", "last_name", "email", "phone", "company", "message", "address", "city", "state", "zip", "country", "value"] },
  { group: "Campaign", keys: ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id", "utm_adgroup", "utm_ad", "adgroup_id", "ad_id", "placement", "network", "device", "matchtype"] },
  { group: "Click & browser IDs", keys: ["gclid", "gbraid", "wbraid", "fbclid", "fbc", "fbp", "ttclid", "msclkid", "ga_client_id", "ga_session_id"] },
  { group: "Context", keys: ["landing_page", "referrer", "user_agent", "client_ip", "event_id", "form_name", "first_touch"] },
];
