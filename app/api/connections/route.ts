import { NextRequest, NextResponse, connection } from "next/server";
import { requireUser } from "@/lib/auth";
import { getGoogleConfig, getMetaConfig, getSetting, getWAConfig } from "@/lib/config";
import { isMailConfigured } from "@/lib/mailer";

/** Which shared connections (set up once in Core settings) are ready. Yes/no only: no keys are returned. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const wa = getWAConfig(), meta = getMetaConfig(), g = getGoogleConfig();
  return NextResponse.json({
    email: isMailConfigured(),
    whatsapp: !!(wa.phoneNumberId && wa.accessToken && wa.appSecret),
    metaLeads: !!(getSetting("meta.appSecret", "META_APP_SECRET") && getSetting("meta.leadVerifyToken", "META_LEAD_VERIFY_TOKEN") && (getSetting("meta.leadsToken", "META_LEADS_TOKEN") || meta.accessToken)),
    metaCapi: !!(meta.pixelId && meta.accessToken),
    google: !!(g.customerId && g.refreshToken && ((g.clientId && g.clientSecret) || getSetting("google.via", "GOOGLE_ADS_VIA") === "connect")),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
