import { enabledModules, licenceState } from "@/lib/licence";
import { NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { parseMobileMenus } from "@/lib/mobile-menu";
import { featureStates } from "@/lib/features";
import { googleLoginOn } from "@/lib/google-login";
import { aiCanHear, aiConfigured } from "@/lib/ai";
import { easyRoles } from "@/lib/packs/hooks";
import { ensurePushKeys, getBrand, getPushConfig, getWAConfig } from "@/lib/config";

/** Public, non-secret config needed before login (branding) and for push. */
export async function GET() {
  await connection(); // read the DB on every request, never prerender
  ensurePushKeys();
  const b = getBrand();
  return NextResponse.json({
    brandName: b.name,
    brandColor: b.color,
    logoUrl: b.logoUrl,
    soundUrl: db.settings.get("sound.url") || "",
    vapidPublicKey: getPushConfig().publicKey,
    cardView: db.settings.get("board.cardView") || "",
    modules: enabledModules(),
    /** Apps the licence allows (the rest show as "not in your plan") */
    licensed: licenceState().allowed,
    whatsappEnabled: !!(getWAConfig().phoneNumberId && getWAConfig().accessToken),
    /** Industry packs: roles that get the simple screens */
    easy: easyRoles(),
    /** Optional features switched on (always on, except a pack's own ones until that pack is added) */
    features: featureStates(),
    /** Phone menu arrangement per app (Settings → Mobile menu) */
    mobileMenu: parseMobileMenus(db.settings.get("menu.mobile")),
    /** "Sign in with Google" button on the login page */
    googleLogin: googleLoginOn(),
    /** Plant pack in simple mode: the stock pages it replaces are hidden for admins too */
    /** An AI model is set up (Settings → AI): AI buttons show only then */
    ai: aiConfigured(),
    /** One of the models can turn voice notes into text */
    aiVoice: aiCanHear(),
    plantSimple: enabledModules().includes("bottling") && db.settings.get("bottling.simple") !== "0",
  });
}
