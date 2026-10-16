import { NextResponse, connection } from "next/server";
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
    vapidPublicKey: getPushConfig().publicKey,
    whatsappEnabled: !!(getWAConfig().phoneNumberId && getWAConfig().accessToken),
  });
}
