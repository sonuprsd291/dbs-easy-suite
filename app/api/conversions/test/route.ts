/**
 * POST /api/conversions/test  { event: "lead" | "qualified" | "converted" }
 *
 * Admin-only credential check that never touches real data:
 *  - Meta: only sent when a Test Event Code is set, so it shows in Events Manager → Test Events
 *  - Google: sent with validateOnly, so Google checks it but records nothing
 *  - GA4: sent to Google's validation address, which records nothing
 */
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getMetaConfig } from "@/lib/config";
import { fireGa4Event, fireGoogleConversion, fireMetaCAPI } from "@/lib/conversions";
import type { ConversionEventName, FullLead } from "@/lib/db";

const EVENTS: ConversionEventName[] = ["lead", "qualified", "converted"];

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { event } = await req.json().catch(() => ({}));
  if (!EVENTS.includes(event)) return NextResponse.json({ error: "event must be lead, qualified or converted" }, { status: 400 });

  const now = new Date().toISOString();
  const testLead: FullLead = {
    id: `test-${Date.now()}`, name: "Test Lead", company: "Test Co", value: 1000,
    phone: "+919000000000", email: "test@example.com", source: "test", stageId: "new", notes: null,
    utmSource: "test", utmMedium: "cpc", utmCampaign: "crm-test", utmContent: null, utmTerm: null,
    fbclid: null, gclid: process.env.GOOGLE_TEST_GCLID ?? null, assignedTo: null, createdAt: now, updatedAt: now, gaClientId: "1234567890.1700000000",
  };

  const meta = getMetaConfig().testEventCode
    ? await fireMetaCAPI(testLead, event)
    : { status: "skipped", detail: "Add a Test Event Code in Settings → Meta first, so test events don't pollute real data" };
  const google = await fireGoogleConversion(testLead, event, { validateOnly: true });

  const ga4 = await fireGa4Event(testLead, event, { validateOnly: true });

  return NextResponse.json({ meta, google, ga4 });
}
