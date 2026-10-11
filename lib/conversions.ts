/**
 * Server-side conversion tracking to Meta (Conversions API) and Google Ads
 * (offline click conversions + enhanced conversions for leads).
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
import db, { type ConversionEventName, type ConversionStatus, type Lead } from "./db";
import {
  DEFAULT_COUNTRY_CODE, GOOGLE_ADS_API_VERSION, META_GRAPH_VERSION,
  getBrand, getGoogleConfig, getMetaConfig,
} from "./config";

type Result = { status: ConversionStatus; detail: string };

export const QUALIFIED_STAGES = new Set(["qualified", "proposal", "won"]);
export const CONVERTED_STAGE = "won";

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

// ---------- Meta Conversions API ----------

export async function fireMetaCAPI(lead: Lead, event: ConversionEventName): Promise<Result> {
  const c = getMetaConfig();
  if (!c.pixelId || !c.accessToken) return { status: "skipped", detail: "Meta Pixel ID / Access Token not set" };

  const userData: Record<string, unknown> = {};
  if (lead.email) userData.em = [sha256(normEmail(lead.email))];
  const ph = lead.phone ? normPhoneDigits(lead.phone) : null;
  if (ph) userData.ph = [sha256(ph)];
  if (lead.fbclid) userData.fbc = `fb.1.${new Date(lead.createdAt).getTime()}.${lead.fbclid}`;
  userData.external_id = [sha256(lead.id)];
  if (!lead.email && !ph && !lead.fbclid) {
    return { status: "skipped", detail: "Lead has no email, phone or fbclid to match on" };
  }

  const isCrm = event !== "lead";
  const eventName = event === "lead" ? "Lead" : event === "qualified" ? c.qualifiedEvent : c.convertedEvent;
  const currency = getGoogleConfig().currency || "INR";

  const customData: Record<string, unknown> = {};
  if (lead.utmSource) customData.utm_source = lead.utmSource;
  if (lead.utmMedium) customData.utm_medium = lead.utmMedium;
  if (lead.utmCampaign) customData.utm_campaign = lead.utmCampaign;
  if (isCrm) {
    // Meta's CRM / conversion-leads format
    customData.event_source = "crm";
    customData.lead_event_source = getBrand().name || "SMB CRM";
  }
  if (event === "converted") {
    // Purchase requires value + currency, even when the deal value is unknown
    customData.value = lead.value > 0 ? lead.value : 0;
    customData.currency = currency;
  }

  const payload: Record<string, unknown> = {
    data: [
      {
        event_name: eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: `${lead.id}:${event}`, // dedupes retries and browser pixel events
        action_source: isCrm ? "system_generated" : "website",
        user_data: userData,
        custom_data: customData,
      },
    ],
  };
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

async function getGoogleAccessToken(): Promise<string | null> {
  if (process.env.GOOGLE_ADS_ACCESS_TOKEN) return process.env.GOOGLE_ADS_ACCESS_TOKEN;
  const { clientId, clientSecret, refreshToken } = getGoogleConfig();
  if (!clientId || !clientSecret || !refreshToken) return null;
  try {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token",
      }),
    });
    const json = await res.json();
    return json.access_token ?? null;
  } catch {
    return null;
  }
}

/** Google wants "yyyy-mm-dd hh:mm:ss+00:00". */
const googleTime = (d: Date) => d.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, "+00:00");

export async function fireGoogleConversion(
  lead: Lead,
  event: ConversionEventName,
  opts: { validateOnly?: boolean } = {}
): Promise<Result> {
  const cfg = getGoogleConfig();
  const action =
    event === "lead" ? cfg.conversionAction : event === "qualified" ? cfg.qualifiedConversionAction : cfg.convertedConversionAction;
  if (!cfg.developerToken || !cfg.customerId) return { status: "skipped", detail: "Google Ads developer token / customer ID not set" };
  if (!action) return { status: "skipped", detail: `No Google conversion action set for "${event}"` };

  const identifiers: Record<string, string>[] = [];
  if (lead.email) identifiers.push({ hashedEmail: sha256(normEmail(lead.email, true)) });
  const ph = lead.phone ? normPhoneDigits(lead.phone) : null;
  if (ph) identifiers.push({ hashedPhoneNumber: sha256(`+${ph}`) });
  if (!lead.gclid && identifiers.length === 0) {
    return { status: "skipped", detail: "Lead has no gclid, email or phone to match on" };
  }

  const accessToken = await getGoogleAccessToken();
  if (!accessToken) return { status: "failed", detail: "Could not get a Google access token — check OAuth settings" };

  const customerId = cfg.customerId.replace(/\D/g, "");
  const conversionAction = action.startsWith("customers/") ? action : `customers/${customerId}/conversionActions/${action.replace(/\D/g, "")}`;
  // The lead event happened when the lead was created; stage events happen now
  const when = event === "lead" ? new Date(lead.createdAt) : new Date();

  const conversion: Record<string, unknown> = {
    conversionAction,
    conversionDateTime: googleTime(when),
    orderId: `${lead.id}-${event}`, // Google dedupes on this
  };
  if (lead.gclid) conversion.gclid = lead.gclid;
  if (identifiers.length) conversion.userIdentifiers = identifiers;
  if (event === "converted" && lead.value > 0) {
    conversion.conversionValue = lead.value;
    conversion.currencyCode = cfg.currency || "INR";
  }

  try {
    const loginCustomerId = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID?.replace(/\D/g, "");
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
    const match = lead.gclid ? "gclid" : "enhanced (email/phone)";
    if (opts.validateOnly) return { status: "sent", detail: `${event} · validated by Google (nothing recorded)` };
    return {
      status: "sent",
      detail: `${event}${conversion.conversionValue ? ` ${conversion.currencyCode} ${lead.value}` : ""} · matched by ${match}`,
    };
  } catch (err) {
    return { status: "failed", detail: String(err) };
  }
}

// ---------- Orchestration ----------

async function fireEvent(lead: Lead, event: ConversionEventName) {
  const jobs: [("meta" | "google"), () => Promise<Result>][] = [
    ["meta", () => fireMetaCAPI(lead, event)],
    ["google", () => fireGoogleConversion(lead, event)],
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
  if (QUALIFIED_STAGES.has(lead.stageId)) await fireEvent(lead, "qualified");
  if (lead.stageId === CONVERTED_STAGE) await fireEvent(lead, "converted");
}
