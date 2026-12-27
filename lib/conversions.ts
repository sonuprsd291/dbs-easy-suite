/**
 * Server-side conversion tracking to Meta (Conversions API), Google Ads
 * (offline click conversions + enhanced conversions for leads) and
 * Google Analytics 4 (Measurement Protocol).
 *
 * Three funnel events, each sent at most once per lead per platform:
 *   lead       — lead created (website form / manual)
 *   qualified  — lead reaches Qualified, Proposal or Won
 *   converted  — lead reaches Won (sends the deal value)
 *
 * Every attempt is logged to the ConversionEvent table (visible in Settings).
 * Failures never block the CRM; they're logged and can be retried by moving
 * the lead again.
 */

import { createHash } from "crypto";
import db, { type ConversionEventName, type ConversionPlatform, type ConversionStatus, type FullLead } from "./db";

type Lead = FullLead;
import {
  DEFAULT_COUNTRY_CODE, GOOGLE_ADS_API_VERSION, META_GRAPH_VERSION,
  getBrand, getGa4Config, getGoogleConfig, getMetaConfig,
} from "./config";
import { accessToken as connectAccessToken, googleConnection } from "./connect";

type Result = { status: ConversionStatus; detail: string };

// Stage.type decides what is sent: "qualified" and "won" stages send Qualified; "won" also sends Converted.

// ---------- normalisation + hashing ----------

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

/** Lowercase + trim. Google also wants dots removed from gmail local parts. */
function normEmail(raw: string, forGoogle = false): string {
  let e = raw.trim().toLowerCase();
  if (forGoogle) {
    const [local, domain] = e.split("@");
    if (domain === "gmail.com" || domain === "googlemail.com") e = `${local.replace(/\./g, "")}@${domain}`;
  }
  return e;
}

/** Digits with country code, e.g. 919876543210. 10-digit numbers get DEFAULT_COUNTRY_CODE. */
function normPhoneDigits(raw: string): string | null {
  let d = raw.replace(/\D/g, "").replace(/^0+/, "");
  if (d.length === 10) d = DEFAULT_COUNTRY_CODE + d;
  return d.length >= 8 ? d : null;
}

/** Lowercase, letters only (Meta/Google name + city normalisation). */
const normText = (v: string) => v.trim().toLowerCase().replace(/[^\p{L}]/gu, "");

const COUNTRY_NAMES: Record<string, string> = {
  india: "IN", bharat: "IN", "united states": "US", usa: "US", "united states of america": "US", us: "US",
  "united kingdom": "GB", uk: "GB", "great britain": "GB", england: "GB", uae: "AE", "united arab emirates": "AE",
  australia: "AU", canada: "CA", singapore: "SG", germany: "DE", france: "FR", "saudi arabia": "SA",
  nepal: "NP", bangladesh: "BD", "sri lanka": "LK", qatar: "QA", oman: "OM", kuwait: "KW", bahrain: "BH",
};
const DEFAULT_COUNTRY = (process.env.DEFAULT_COUNTRY || "IN").toUpperCase();

/** ISO-3166 alpha-2, uppercase. Falls back to DEFAULT_COUNTRY. */
function countryCode(raw: string | null | undefined): string {
  if (!raw) return DEFAULT_COUNTRY;
  const v = raw.trim();
  if (/^[a-z]{2}$/i.test(v)) return v.toUpperCase();
  return COUNTRY_NAMES[v.toLowerCase()] ?? DEFAULT_COUNTRY;
}

function nameParts(lead: Lead): { fn: string | null; ln: string | null } {
  if (lead.firstName || lead.lastName) return { fn: lead.firstName ?? null, ln: lead.lastName ?? null };
  const parts = (lead.name || "").trim().split(/\s+/);
  if (parts.length < 2 || lead.name.includes("@")) return { fn: null, ln: null };
  return { fn: parts[0], ln: parts.slice(1).join(" ") };
}

/** Lead came from a website visit (vs. typed in by staff). */
const isWebLead = (lead: Lead) => !!(lead.landingPage || lead.userAgent || lead.fbp || lead.fbc || lead.gclid);

// ---------- Meta Conversions API ----------

export async function fireMetaCAPI(lead: Lead, event: ConversionEventName): Promise<Result> {
  const c = getMetaConfig();
  if (!c.pixelId || !c.accessToken) return { status: "skipped", detail: "Meta Pixel ID / Access Token not set" };

  const userData: Record<string, unknown> = {};
  if (lead.email) userData.em = [sha256(normEmail(lead.email))];
  const ph = lead.phone ? normPhoneDigits(lead.phone) : null;
  if (ph) userData.ph = [sha256(ph)];
  const { fn, ln } = nameParts(lead);
  if (fn) userData.fn = [sha256(normText(fn))];
  if (ln) userData.ln = [sha256(normText(ln))];
  if (lead.city) userData.ct = [sha256(normText(lead.city))];
  if (lead.state) userData.st = [sha256(normText(lead.state))];
  if (lead.zip) userData.zp = [sha256(lead.zip.replace(/\s/g, "").toLowerCase())];
  if (lead.country || ph) userData.country = [sha256(countryCode(lead.country).toLowerCase())];
  userData.external_id = [sha256(lead.id)];
  // Browser identifiers are sent as-is (not hashed)
  const fbc = lead.fbc || (lead.fbclid ? `fb.1.${new Date(lead.createdAt).getTime()}.${lead.fbclid}` : null);
  if (fbc) userData.fbc = fbc;
  if (lead.fbp) userData.fbp = lead.fbp;
  if (lead.clientIp) userData.client_ip_address = lead.clientIp;
  if (lead.userAgent) userData.client_user_agent = lead.userAgent;
  if (!lead.email && !ph && !fbc && !lead.fbp) {
    return { status: "skipped", detail: "Lead has no email, phone, fbc or fbp to match on" };
  }

  const isCrm = event !== "lead";
  const eventName = event === "lead" ? "Lead" : event === "qualified" ? c.qualifiedEvent : c.convertedEvent;
  const currency = getGoogleConfig().currency || "INR";

  const customData: Record<string, unknown> = {};
  if (lead.utmSource) customData.utm_source = lead.utmSource;
  if (lead.utmMedium) customData.utm_medium = lead.utmMedium;
  if (lead.utmCampaign) customData.utm_campaign = lead.utmCampaign;
  if (lead.utmContent) customData.utm_content = lead.utmContent;
  if (lead.utmTerm) customData.utm_term = lead.utmTerm;
  if (lead.adGroup) customData.ad_group = lead.adGroup;
  if (lead.ad) customData.ad_name = lead.ad;
  if (lead.formName) customData.form_name = lead.formName;
  if (isCrm) {
    // Meta's CRM / conversion-leads format
    customData.event_source = "crm";
    customData.lead_event_source = getBrand().name || "DBS Easy Business Suite";
  }
  if (event === "converted") {
    // Purchase requires value + currency, even when the deal value is unknown
    customData.value = lead.value > 0 ? lead.value : 0;
    customData.currency = currency;
  }

  // Website "Lead" events need a user agent + page URL; otherwise report as a CRM/system event.
  const web = !isCrm && isWebLead(lead) && !!lead.userAgent;
  const ev: Record<string, unknown> = {
    event_name: eventName,
    // Lead = when the form was submitted; later stages = now
    event_time: Math.floor((event === "lead" ? new Date(lead.createdAt).getTime() : Date.now()) / 1000),
    // Same event_id as the browser Pixel (if the site sent one) so Meta dedupes the pair
    event_id: event === "lead" && lead.pixelEventId ? lead.pixelEventId : `${lead.id}:${event}`,
    action_source: web ? "website" : "system_generated",
    user_data: userData,
    custom_data: customData,
  };
  if (web && lead.landingPage) ev.event_source_url = lead.landingPage;
  const payload: Record<string, unknown> = { data: [ev] };
  if (c.testEventCode) payload.test_event_code = c.testEventCode;

  try {
    const res = await fetch(
      `https://graph.facebook.com/${META_GRAPH_VERSION}/${c.pixelId}/events?access_token=${encodeURIComponent(c.accessToken)}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.error) {
      return { status: "failed", detail: `${eventName}: ${json.error?.message ?? `HTTP ${res.status}`}` };
    }
    return {
      status: "sent",
      detail: `${eventName}${event === "converted" ? ` ${currency} ${lead.value}` : ""} · received ${json.events_received ?? "?"}${c.testEventCode ? " (test)" : ""}`,
    };
  } catch (err) {
    return { status: "failed", detail: `${eventName}: ${String(err)}` };
  }
}

// ---------- Google Ads ----------

let lastGoogleTokenError = "";

async function getGoogleAccessToken(): Promise<string | null> {
  lastGoogleTokenError = "";
  if (process.env.GOOGLE_ADS_ACCESS_TOKEN) return process.env.GOOGLE_ADS_ACCESS_TOKEN;
  const { clientId, clientSecret, refreshToken } = getGoogleConfig();
  // Connected with "Continue with Google": the DBS connect service refreshes the token
  const gc = googleConnection();
  if (gc?.products.includes("conversions")) {
    try { return await connectAccessToken("google", gc.refreshToken.trim()); }
    catch (err) { lastGoogleTokenError = `${err instanceof Error ? err.message : String(err)} (Core settings → Google Ads → Continue with Google)`; return null; }
  }
  const missing = [!clientId && "Client ID", !clientSecret && "Client Secret", !refreshToken && "Refresh Token"].filter(Boolean);
  if (missing.length) { lastGoogleTokenError = `missing ${missing.join(", ")}`; return null; }
  try {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId.trim(), client_secret: clientSecret.trim(), refresh_token: refreshToken.trim(), grant_type: "refresh_token",
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (json.access_token) return json.access_token;
    const code = json.error ?? `HTTP ${res.status}`;
    const hint =
      code === "invalid_grant" ? "refresh token is expired, revoked or was issued to a different Client ID — generate a new one" :
      code === "invalid_client" ? "Client ID / Client Secret are wrong or don't match the Playground credentials" :
      code === "unauthorized_client" ? "the OAuth client isn't allowed this scope" : "";
    lastGoogleTokenError = `${code}${json.error_description ? ` (${json.error_description})` : ""}${hint ? ` — ${hint}` : ""}`;
    return null;
  } catch (err) {
    lastGoogleTokenError = String(err);
    return null;
  }
}

/** Google wants "yyyy-mm-dd hh:mm:ss+00:00". */
const googleTime = (d: Date) => d.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, "+00:00");

/**
 * Google's current upload route (the Data Manager API). New Google Ads API users can no longer
 * use ConversionUploadService.UploadClickConversions. Needs the Data Manager API enabled on the
 * Cloud project and an OAuth token with the https://www.googleapis.com/auth/datamanager scope.
 */
async function uploadViaDataManager(a: {
  lead: Lead; event: ConversionEventName; cfg: ReturnType<typeof getGoogleConfig>; action: string;
  customerId: string; click: { gclid?: string; gbraid?: string; wbraid?: string } | null; accessToken: string; validateOnly: boolean;
}): Promise<Result> {
  const { lead, event, cfg, action, customerId, click, accessToken, validateOnly } = a;
  const actionId = action.replace(/^.*conversionActions\//, "").replace(/\D/g, "");
  const loginId = (cfg.loginCustomerId || "").replace(/\D/g, "") || customerId;
  const when = event === "lead" ? new Date(lead.createdAt) : new Date();

  const userIdentifiers: Record<string, unknown>[] = [];
  if (lead.email) userIdentifiers.push({ emailAddress: sha256(normEmail(lead.email, true)) });
  const ph = lead.phone ? normPhoneDigits(lead.phone) : null;
  if (ph) userIdentifiers.push({ phoneNumber: sha256(`+${ph}`) });
  const { fn, ln } = nameParts(lead);
  if (fn && ln && lead.zip) {
    userIdentifiers.push({
      address: {
        givenName: sha256(normText(fn)),
        familyName: sha256(normText(ln)),
        regionCode: countryCode(lead.country),
        postalCode: lead.zip.replace(/\s/g, ""),
      },
    });
  }

  const ev: Record<string, unknown> = {
    eventTimestamp: when.toISOString(),
    transactionId: `${lead.id}-${event}`, // Google dedupes on this
    eventSource: "WEB",
  };
  if (click) ev.adIdentifiers = click;
  if (userIdentifiers.length) ev.userData = { userIdentifiers };
  if (event === "converted" && lead.value > 0) {
    ev.conversionValue = lead.value;
    ev.currency = cfg.currency || "INR";
  }

  try {
    const res = await fetch("https://datamanager.googleapis.com/v1/events:ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        destinations: [{
          operatingAccount: { accountType: "GOOGLE_ADS", accountId: customerId },
          loginAccount: { accountType: "GOOGLE_ADS", accountId: loginId },
          productDestinationId: actionId,
        }],
        encoding: "HEX",
        consent: { adUserData: "CONSENT_GRANTED", adPersonalization: "CONSENT_GRANTED" },
        events: [ev],
        validateOnly,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = json.error ?? {};
      let msg: string = e.message ?? `HTTP ${res.status}`;
      const violation = (e.details ?? []).flatMap((d: { fieldViolations?: { description?: string }[] }) => d.fieldViolations ?? [])[0]?.description;
      if (violation) msg += ` — ${violation}`;
      if (res.status === 403 && /scope|insufficient/i.test(JSON.stringify(e))) {
        msg = msg.replace(/\.+$/, "") + ". Generate a new Refresh Token with the scope https://www.googleapis.com/auth/datamanager and enable the Data Manager API on your Google Cloud project";
      }
      return { status: "failed", detail: msg };
    }
    const match = click ? Object.keys(click)[0] : "enhanced (email/phone)";
    if (validateOnly) return { status: "sent", detail: `${event} · validated by Google (nothing recorded)` };
    return {
      status: "sent",
      detail: `${event}${ev.conversionValue ? ` ${ev.currency} ${lead.value}` : ""} · matched by ${match}`,
    };
  } catch (err) {
    return { status: "failed", detail: String(err) };
  }
}

export async function fireGoogleConversion(
  lead: Lead,
  event: ConversionEventName,
  opts: { validateOnly?: boolean } = {}
): Promise<Result> {
  const cfg = getGoogleConfig();
  const action =
    event === "lead" ? cfg.conversionAction : event === "qualified" ? cfg.qualifiedConversionAction : cfg.convertedConversionAction;
  const legacy = process.env.GOOGLE_ADS_UPLOAD_METHOD === "legacy";
  if (!cfg.customerId || (legacy && !cfg.developerToken)) {
    return { status: "skipped", detail: legacy ? "Google Ads developer token / customer ID not set" : "Google Ads customer ID not set" };
  }
  if (!action) return { status: "skipped", detail: `No Google conversion action set for "${event}"` };

  const identifiers: Record<string, unknown>[] = [];
  if (lead.email) identifiers.push({ hashedEmail: sha256(normEmail(lead.email, true)) });
  const ph = lead.phone ? normPhoneDigits(lead.phone) : null;
  if (ph) identifiers.push({ hashedPhoneNumber: sha256(`+${ph}`) });
  // Address match needs first + last name + country + postcode together
  const { fn, ln } = nameParts(lead);
  if (fn && ln && lead.zip) {
    identifiers.push({
      addressInfo: {
        hashedFirstName: sha256(normText(fn)),
        hashedLastName: sha256(normText(ln)),
        countryCode: countryCode(lead.country),
        postalCode: lead.zip.replace(/\s/g, ""),
        ...(lead.city ? { city: lead.city.trim() } : {}),
        ...(lead.state ? { state: lead.state.trim() } : {}),
      },
    });
  }
  // Google accepts exactly one click ID per conversion
  const click = lead.gclid ? { gclid: lead.gclid } : lead.gbraid ? { gbraid: lead.gbraid } : lead.wbraid ? { wbraid: lead.wbraid } : null;
  if (!click && identifiers.length === 0) {
    return { status: "skipped", detail: "Lead has no gclid/gbraid/wbraid, email or phone to match on" };
  }

  const accessToken = await getGoogleAccessToken();
  if (!accessToken) return { status: "failed", detail: `Could not get a Google access token: ${lastGoogleTokenError || "check OAuth settings"}` };

  const customerId = cfg.customerId.replace(/\D/g, "");
  if (!legacy) return uploadViaDataManager({ lead, event, cfg, action, customerId, click, accessToken, validateOnly: !!opts.validateOnly });
  const conversionAction = action.startsWith("customers/") ? action : `customers/${customerId}/conversionActions/${action.replace(/\D/g, "")}`;
  // The lead event happened when the lead was created; stage events happen now
  const when = event === "lead" ? new Date(lead.createdAt) : new Date();

  const conversion: Record<string, unknown> = {
    conversionAction,
    conversionDateTime: googleTime(when),
    orderId: `${lead.id}-${event}`, // Google dedupes on this
  };
  if (click) Object.assign(conversion, click);
  if (identifiers.length) conversion.userIdentifiers = identifiers;
  if (event === "converted" && lead.value > 0) {
    conversion.conversionValue = lead.value;
    conversion.currencyCode = cfg.currency || "INR";
  }

  try {
    const loginCustomerId = cfg.loginCustomerId?.replace(/\D/g, "");
    const res = await fetch(
      `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${customerId}:uploadClickConversions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
          "developer-token": cfg.developerToken,
          ...(loginCustomerId ? { "login-customer-id": loginCustomerId } : {}),
        },
        body: JSON.stringify({ conversions: [conversion], partialFailure: true, validateOnly: !!opts.validateOnly }),
      }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = json.error?.details?.[0]?.errors?.[0]?.message ?? json.error?.message ?? `HTTP ${res.status}`;
      return { status: "failed", detail: msg };
    }
    if (json.partialFailureError) {
      return { status: "failed", detail: json.partialFailureError.message ?? "Partial failure" };
    }
    const match = click ? Object.keys(click)[0] : "enhanced (email/phone)";
    if (opts.validateOnly) return { status: "sent", detail: `${event} · validated by Google (nothing recorded)` };
    return {
      status: "sent",
      detail: `${event}${conversion.conversionValue ? ` ${conversion.currencyCode} ${lead.value}` : ""} · matched by ${match}`,
    };
  } catch (err) {
    return { status: "failed", detail: String(err) };
  }
}

// ---------- Google Analytics 4 ----------

const GA_SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Sends generate_lead / qualify_lead / close_convert_lead. Only leads with a GA client ID (captured on the
 * website) are sent: a made-up ID would show up in reports as a new visitor with no traffic source.
 * No personal data is included; Google Analytics forbids it.
 */
export async function fireGa4Event(
  lead: Lead,
  event: ConversionEventName,
  opts: { validateOnly?: boolean } = {}
): Promise<Result> {
  const cfg = getGa4Config();
  if (!cfg.measurementId || !cfg.apiSecret) return { status: "skipped", detail: "GA4 Measurement ID / API secret not set" };
  if (!/^G-[A-Z0-9]+$/.test(cfg.measurementId)) return { status: "failed", detail: "GA4 Measurement ID should look like G-XXXXXXXXXX" };
  if (event === "lead" && cfg.leadEvent.toLowerCase() === "off") return { status: "skipped", detail: "GA4 lead event is turned off in Settings" };
  const name = event === "lead" ? cfg.leadEvent : event === "qualified" ? "qualify_lead" : "close_convert_lead";
  // Google silently drops events with an invalid name, so catch it here
  if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(name)) return { status: "failed", detail: `"${name}" isn't a valid GA4 event name (letters, numbers and _ only, up to 40)` };
  if (!lead.gaClientId) return { status: "skipped", detail: "Lead has no Google Analytics client ID (it didn't come from a tracked website visit)" };

  // Lead = when the form was submitted; later stages = now
  const when = event === "lead" ? new Date(lead.createdAt).getTime() : Date.now();
  const params: Record<string, unknown> = { engagement_time_msec: 1 };
  if (lead.source) params.lead_source = lead.source;
  // The session ID is the session's start time in seconds. Joining a days-old session would distort it.
  const sessionStart = Number(lead.gaSessionId) * 1000;
  if (sessionStart && when - sessionStart < GA_SESSION_MAX_AGE_MS) params.session_id = lead.gaSessionId;
  const currency = getGoogleConfig().currency || "INR";
  const withValue = event === "converted" && lead.value > 0;
  if (withValue) {
    params.value = lead.value;
    params.currency = currency;
  }

  const query = new URLSearchParams({ measurement_id: cfg.measurementId, api_secret: cfg.apiSecret });
  try {
    const res = await fetch(`https://www.google-analytics.com/${opts.validateOnly ? "debug/" : ""}mp/collect?${query}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: lead.gaClientId, timestamp_micros: when * 1000, events: [{ name, params }] }),
    });
    if (!res.ok) return { status: "failed", detail: `${name}: HTTP ${res.status}` };
    if (opts.validateOnly) {
      const json = await res.json().catch(() => null);
      if (!Array.isArray(json?.validationMessages)) return { status: "failed", detail: `${name}: unexpected reply from Google's validator` };
      const problem = json.validationMessages[0];
      if (problem) return { status: "failed", detail: `${name}: ${problem.description ?? problem.validationCode ?? "rejected"}` };
      return { status: "sent", detail: `${name} · format is valid (nothing recorded). Google can't check the Measurement ID or API secret here: confirm with a real lead in GA4 → Realtime` };
    }
    return { status: "sent", detail: `${name}${withValue ? ` ${currency} ${lead.value}` : ""}` };
  } catch (err) {
    // The URL holds the API secret, so only the error's own message is logged
    return { status: "failed", detail: `${name}: ${err instanceof Error ? err.message : "network error"}` };
  }
}

// ---------- Orchestration ----------

async function fireEvent(lead: Lead, event: ConversionEventName) {
  const jobs: [ConversionPlatform, () => Promise<Result>][] = [
    ["meta", () => fireMetaCAPI(lead, event)],
    ["google", () => fireGoogleConversion(lead, event)],
    ["ga4", () => fireGa4Event(lead, event)],
  ];
  await Promise.all(
    jobs.map(async ([platform, run]) => {
      if (db.conversionEvent.wasSent(lead.id, event, platform)) return; // once per lead
      const r = await run();
      db.conversionEvent.record(lead.id, event, platform, r.status, r.detail);
      const log = r.status === "failed" ? console.warn : console.log;
      log(`[conversions] ${platform} ${event} ${r.status}: ${r.detail}`);
    })
  );
}

/** New lead. Also fires stage events if it was created straight into a later stage. */
export async function fireConversions(lead: Lead) {
  await fireEvent(lead, "lead");
  await fireStageConversions(lead);
}

/** Call after a lead's stage changes. Qualified is always sent before converted. */
export async function fireStageConversions(lead: Lead) {
  const type = db.stage.findById(lead.stageId)?.type ?? "open";
  if (type === "qualified" || type === "won") await fireEvent(lead, "qualified");
  if (type === "won") {
    // Send what was actually billed when an industry pack knows it (repair invoices), and keep it as the deal value
    try { const { syncDealValue } = await import("@/lib/packs/hooks"); lead = syncDealValue(lead.id) ?? lead; } catch { /* keep the lead's own value */ }
    await fireEvent(lead, "converted");
  }
}
