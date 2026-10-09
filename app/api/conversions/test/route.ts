/**
 * GET /api/conversions/test
 *
 * Fires a test Lead event using the current env config.
 * Use this to verify credentials without touching production data.
 *
 * For Meta: set META_TEST_EVENT_CODE in .env.local to see the event
 * in Meta Events Manager → Test Events tab.
 */

import { NextResponse } from "next/server";
import { fireMetaCAPI, fireGoogleEnhancedConversion } from "@/lib/conversions";
import type { Lead } from "@/lib/db";

const TEST_LEAD: Lead = {
  id: "test-lead-000",
  name: "Test User",
  company: "Test Co",
  value: 0,
  phone: "+910000000000",
  email: "test@example.com",
  source: "test",
  stageId: "new",
  notes: null,
  utmSource: "test",
  utmMedium: "cpc",
  utmCampaign: "test-campaign",
  utmContent: null,
  utmTerm: null,
  fbclid: process.env.META_TEST_FBCLID ?? null,
  gclid: process.env.GOOGLE_TEST_GCLID ?? null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

export async function GET() {
  const results: Record<string, string> = {};

  // Meta CAPI
  if (process.env.META_PIXEL_ID && process.env.META_ACCESS_TOKEN) {
    try {
      await fireMetaCAPI(TEST_LEAD, "Lead");
      results.meta = "fired — check server logs";
    } catch (e) {
      results.meta = `error: ${e}`;
    }
  } else {
    results.meta = "skipped (META_PIXEL_ID or META_ACCESS_TOKEN not set)";
  }

  // Google
  const googleConfigured =
    process.env.GOOGLE_ADS_DEVELOPER_TOKEN &&
    process.env.GOOGLE_ADS_CUSTOMER_ID &&
    process.env.GOOGLE_ADS_CONVERSION_ACTION &&
    (process.env.GOOGLE_ADS_ACCESS_TOKEN ||
      (process.env.GOOGLE_ADS_CLIENT_ID &&
        process.env.GOOGLE_ADS_CLIENT_SECRET &&
        process.env.GOOGLE_ADS_REFRESH_TOKEN));

  if (googleConfigured) {
    if (!TEST_LEAD.gclid) {
      results.google = "skipped — set GOOGLE_TEST_GCLID in .env.local to test";
    } else {
      try {
        await fireGoogleEnhancedConversion(TEST_LEAD);
        results.google = "fired — check server logs";
      } catch (e) {
        results.google = `error: ${e}`;
      }
    }
  } else {
    results.google = "skipped (GOOGLE_ADS_* vars not set)";
  }

  return NextResponse.json({ ok: true, results });
}
