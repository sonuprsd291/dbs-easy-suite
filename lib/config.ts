/**
 * Runtime config — reads from the Settings DB first, falls back to env vars.
 * This means values set in the Settings UI always win over .env.local.
 */
import webpush from "web-push";
import db from "@/lib/db";

export function getSetting(dbKey: string, envKey: string, fallback = ""): string {
  try {
    return db.settings.get(dbKey) || process.env[envKey] || fallback;
  } catch {
    return process.env[envKey] || fallback;
  }
}

// The old CRM's product name, brought over by the CRM import or an old .env: it isn't this suite's name
const OLD_NAME = /^dbs\s*easy\s*crm$/i;

export function getBrand() {
  const name = getSetting("brand.name", "NEXT_PUBLIC_BRAND_NAME", "DBS Easy Business Suite");
  return {
    name: OLD_NAME.test(name.trim()) ? "DBS Easy Business Suite" : name,
    color: getSetting("brand.color", "NEXT_PUBLIC_BRAND_COLOR", "#2563eb"),
    logoUrl: getSetting("brand.logoUrl", "NEXT_PUBLIC_BRAND_LOGO_URL", ""),
    supportEmail: getSetting("brand.supportEmail", "NEXT_PUBLIC_SUPPORT_EMAIL", ""),
  };
}

export function getWAConfig() {
  return {
    phoneNumberId: getSetting("wa.phoneNumberId", "WA_PHONE_NUMBER_ID"),
    accessToken: getSetting("wa.accessToken", "WA_ACCESS_TOKEN"),
    verifyToken: getSetting("wa.verifyToken", "WA_VERIFY_TOKEN"),
    appSecret: getSetting("wa.appSecret", "WA_APP_SECRET"),
    wabaId: getSetting("wa.wabaId", "WA_WABA_ID"),
  };
}

export function getMetaConfig() {
  return {
    pixelId: getSetting("meta.pixelId", "META_PIXEL_ID"),
    accessToken: getSetting("meta.accessToken", "META_ACCESS_TOKEN"),
    testEventCode: getSetting("meta.testEventCode", "META_TEST_EVENT_CODE"),
    qualifiedEvent: getSetting("meta.qualifiedEvent", "META_QUALIFIED_EVENT", "QualifiedLead"),
    convertedEvent: getSetting("meta.convertedEvent", "META_CONVERTED_EVENT", "Purchase"),
  };
}

export function getGoogleConfig() {
  return {
    developerToken: getSetting("google.developerToken", "GOOGLE_ADS_DEVELOPER_TOKEN"),
    customerId: getSetting("google.customerId", "GOOGLE_ADS_CUSTOMER_ID"),
    loginCustomerId: getSetting("google.loginCustomerId", "GOOGLE_ADS_LOGIN_CUSTOMER_ID"),
    conversionAction: getSetting("google.conversionAction", "GOOGLE_ADS_CONVERSION_ACTION"),
    qualifiedConversionAction: getSetting("google.qualifiedConversionAction", "GOOGLE_ADS_QUALIFIED_CONVERSION_ACTION"),
    convertedConversionAction: getSetting("google.convertedConversionAction", "GOOGLE_ADS_CONVERTED_CONVERSION_ACTION"),
    currency: getSetting("google.currency", "GOOGLE_ADS_CURRENCY", "INR"),
    clientId: getSetting("google.clientId", "GOOGLE_ADS_CLIENT_ID"),
    clientSecret: getSetting("google.clientSecret", "GOOGLE_ADS_CLIENT_SECRET"),
    refreshToken: getSetting("google.refreshToken", "GOOGLE_ADS_REFRESH_TOKEN"),
  };
}

/** Google Analytics 4 (Measurement Protocol). leadEvent "off" = the website already sends its own lead event. */
export function getGa4Config() {
  return {
    measurementId: getSetting("ga4.measurementId", "GA4_MEASUREMENT_ID").trim().toUpperCase(),
    apiSecret: getSetting("ga4.apiSecret", "GA4_API_SECRET").trim(),
    leadEvent: getSetting("ga4.leadEvent", "GA4_LEAD_EVENT", "generate_lead").trim(),
  };
}

export function getPushConfig() {
  return {
    publicKey: getSetting("vapid.publicKey", "NEXT_PUBLIC_VAPID_PUBLIC_KEY"),
    privateKey: getSetting("vapid.privateKey", "VAPID_PRIVATE_KEY"),
    email: getSetting("vapid.email", "VAPID_EMAIL", "mailto:admin@example.com"),
  };
}

/** Meta Graph API version used for CAPI and WhatsApp. */
export const META_GRAPH_VERSION = process.env.META_GRAPH_VERSION || "v24.0";
/** Google Ads API version. v24 is supported until ~May 2027. */
export const GOOGLE_ADS_API_VERSION = process.env.GOOGLE_ADS_API_VERSION || "v24";
/** Used to complete 10-digit local phone numbers before hashing. */
export const DEFAULT_COUNTRY_CODE = (process.env.DEFAULT_COUNTRY_CODE || "91").replace(/\D/g, "");

/**
 * Push notifications work out of the box: if no VAPID keys are set (Settings or env),
 * a unique pair is generated once and stored, so nobody has to run a command.
 */
export function ensurePushKeys() {
  try {
    if (getSetting("vapid.publicKey", "NEXT_PUBLIC_VAPID_PUBLIC_KEY") && getSetting("vapid.privateKey", "VAPID_PRIVATE_KEY")) return;
    const keys = webpush.generateVAPIDKeys();
    const admin = db.user.findAll().find((u) => u.role === "admin" && u.active);
    const data: Record<string, string> = { "vapid.publicKey": keys.publicKey, "vapid.privateKey": keys.privateKey };
    if (!getSetting("vapid.email", "VAPID_EMAIL") && admin) data["vapid.email"] = `mailto:${admin.email}`;
    db.settings.setMany(data);
  } catch (err) {
    console.warn("[push] could not generate VAPID keys:", err);
  }
}
