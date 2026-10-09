/**
 * Server-side conversion firing
 *
 * Meta Conversions API  — fires if META_PIXEL_ID + META_ACCESS_TOKEN are set
 * Google Enhanced Conv  — fires if GOOGLE_ADS_* vars are set (gclid required on lead)
 *
 * Both are best-effort: a failure logs a warning but never breaks the lead save.
 */

import { createHash } from "crypto";
import type { Lead } from "./db";

// ---------- helpers ----------

function sha256(value: string): string {
  return createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}

function hashPhone(raw: string): string {
  // Normalise to E.164-ish digits only, then hash
  const digits = raw.replace(/\D/g, "");
  return createHash("sha256").update(digits).digest("hex");
}

// ---------- Meta CAPI ----------

export async function fireMetaCAPI(
  lead: Lead,
  eventName: "Lead" | "CompleteRegistration" = "Lead"
) {
  const pixelId = process.env.META_PIXEL_ID;
  const token   = process.env.META_ACCESS_TOKEN;
  if (!pixelId || !token) return; // not configured

  const userData: Record<string, string> = {};
  if (lead.email) userData.em = sha256(lead.email);
  if (lead.phone) userData.ph = hashPhone(lead.phone);
  if (lead.fbclid) userData.fbc = `fb.1.${Date.now()}.${lead.fbclid}`;

  const customData: Record<string, string> = {};
  if (lead.utmSource)   customData.utm_source   = lead.utmSource;
  if (lead.utmMedium)   customData.utm_medium   = lead.utmMedium;
  if (lead.utmCampaign) customData.utm_campaign = lead.utmCampaign;
  if (lead.utmContent)  customData.utm_content  = lead.utmContent;
  if (lead.utmTerm)     customData.utm_term     = lead.utmTerm;

  const payload = {
    data: [
      {
        event_name: eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: lead.id,
        action_source: "website",
        user_data: userData,
        custom_data: customData,
      },
    ],
    // test_event_code: process.env.META_TEST_EVENT_CODE,  // uncomment to verify
  };

  try {
    const res = await fetch(
      `https://graph.facebook.com/v19.0/${pixelId}/events?access_token=${token}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    const json = await res.json();
    if (!res.ok || json.error) {
      console.warn("[Meta CAPI] error:", JSON.stringify(json));
    } else {
      console.log(`[Meta CAPI] ${eventName} sent — events_received: ${json.events_received}`);
    }
  } catch (err) {
    console.warn("[Meta CAPI] fetch failed:", err);
  }
}

// ---------- Google Enhanced Conversions ----------

async function getGoogleAccessToken(): Promise<string | null> {
  // If a static access token is set, use it (short-lived; good for testing)
  if (process.env.GOOGLE_ADS_ACCESS_TOKEN) return process.env.GOOGLE_ADS_ACCESS_TOKEN;

  // Otherwise exchange a refresh token for a short-lived access token
  const clientId     = process.env.GOOGLE_ADS_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_ADS_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) return null;

  try {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
    });
    const json = await res.json();
    return json.access_token ?? null;
  } catch (err) {
    console.warn("[Google Ads] token refresh failed:", err);
    return null;
  }
}

export async function fireGoogleEnhancedConversion(lead: Lead) {
  const devToken         = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  const customerId       = process.env.GOOGLE_ADS_CUSTOMER_ID;       // digits only, no dashes
  const conversionAction = process.env.GOOGLE_ADS_CONVERSION_ACTION; // resource name or just the ID

  if (!devToken || !customerId || !conversionAction) return; // not configured
  if (!lead.gclid) return; // nothing to match without a click ID

  const accessToken = await getGoogleAccessToken();
  if (!accessToken) {
    console.warn("[Google Ads] no access token — skipping");
    return;
  }

  // Build the resource name if the env var is just a numeric ID
  const actionResourceName = conversionAction.startsWith("customers/")
    ? conversionAction
    : `customers/${customerId}/conversionActions/${conversionAction}`;

  const payload = {
    conversions: [
      {
        gclid: lead.gclid,
        conversion_action: actionResourceName,
        conversion_date_time: new Date(lead.createdAt)
          .toISOString()
          .replace("T", " ")
          .replace(/\.\d{3}Z$/, "+00:00"),
        conversion_value: lead.value > 0 ? lead.value : undefined,
        currency_code: lead.value > 0 ? (process.env.GOOGLE_ADS_CURRENCY ?? "INR") : undefined,
        // Enhanced conversion data (hashed)
        user_identifiers: [
          ...(lead.email ? [{ hashed_email: sha256(lead.email) }] : []),
          ...(lead.phone ? [{ hashed_phone_number: hashPhone(lead.phone) }] : []),
        ],
      },
    ],
    partial_failure: true,
  };

  try {
    const res = await fetch(
      `https://googleads.googleapis.com/v16/customers/${customerId}:uploadClickConversions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
          "developer-token": devToken,
          ...(process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID
            ? { "login-customer-id": process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID }
            : {}),
        },
        body: JSON.stringify(payload),
      }
    );
    const json = await res.json();
    if (!res.ok) {
      console.warn("[Google Ads] upload failed:", JSON.stringify(json));
    } else if (json.partialFailureError) {
      console.warn("[Google Ads] partial failure:", JSON.stringify(json.partialFailureError));
    } else {
      console.log("[Google Ads] conversion uploaded:", JSON.stringify(json.results?.[0] ?? json));
    }
  } catch (err) {
    console.warn("[Google Ads] fetch failed:", err);
  }
}

// ---------- Combined fire ----------

export async function fireConversions(lead: Lead) {
  await Promise.allSettled([
    fireMetaCAPI(lead),
    fireGoogleEnhancedConversion(lead),
  ]);
}
