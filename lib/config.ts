/**
 * Runtime config — reads from the Settings DB first, falls back to env vars.
 * This means values set in the Settings UI always win over .env.local.
 */
import db from "@/lib/db";

function getSetting(dbKey: string, envKey: string, fallback = ""): string {
  try {
    return db.settings.get(dbKey) || process.env[envKey] || fallback;
  } catch {
    return process.env[envKey] || fallback;
  }
}

export function getBrand() {
  return {
    name: getSetting("brand.name", "NEXT_PUBLIC_BRAND_NAME", "SMB CRM"),
    color: getSetting("brand.color", "NEXT_PUBLIC_BRAND_COLOR", "#6366f1"),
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
  };
}

export function getMetaConfig() {
  return {
    pixelId: getSetting("meta.pixelId", "META_PIXEL_ID"),
    accessToken: getSetting("meta.accessToken", "META_ACCESS_TOKEN"),
    testEventCode: getSetting("meta.testEventCode", "META_TEST_EVENT_CODE"),
  };
}

export function getGoogleConfig() {
  return {
    developerToken: getSetting("google.developerToken", "GOOGLE_ADS_DEVELOPER_TOKEN"),
    customerId: getSetting("google.customerId", "GOOGLE_ADS_CUSTOMER_ID"),
    conversionAction: getSetting("google.conversionAction", "GOOGLE_ADS_CONVERSION_ACTION"),
    currency: getSetting("google.currency", "GOOGLE_ADS_CURRENCY", "INR"),
    clientId: getSetting("google.clientId", "GOOGLE_ADS_CLIENT_ID"),
    clientSecret: getSetting("google.clientSecret", "GOOGLE_ADS_CLIENT_SECRET"),
    refreshToken: getSetting("google.refreshToken", "GOOGLE_ADS_REFRESH_TOKEN"),
  };
}

export function getPushConfig() {
  return {
    publicKey: getSetting("vapid.publicKey", "NEXT_PUBLIC_VAPID_PUBLIC_KEY"),
    privateKey: getSetting("vapid.privateKey", "VAPID_PRIVATE_KEY"),
    email: getSetting("vapid.email", "VAPID_EMAIL", "mailto:admin@example.com"),
  };
}
