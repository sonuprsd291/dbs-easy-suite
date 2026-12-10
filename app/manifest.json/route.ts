import { NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { getBrand } from "@/lib/config";
import { brandIconVersion } from "@/lib/brand-icon";

/** PWA manifest built from Settings → Company profile, so the installed app uses your name, colour and logo. */
export async function GET() {
  await connection();
  const b = getBrand();
  // An uploaded logo becomes a proper square app icon (white tile, safe margin for round masks); otherwise the built-in one
  const v = brandIconVersion();
  const icons = db.settings.get("logo.data")
    ? [
        { src: `/api/brand/icon?k=icon&s=192&v=${v}`, sizes: "192x192", type: "image/png", purpose: "any" },
        { src: `/api/brand/icon?k=icon&s=512&v=${v}`, sizes: "512x512", type: "image/png", purpose: "any" },
        { src: `/api/brand/icon?k=maskable&s=512&v=${v}`, sizes: "512x512", type: "image/png", purpose: "maskable" },
      ]
    : [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any maskable" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
      ];
  return new NextResponse(
    JSON.stringify({
      name: b.name,
      short_name: b.name.length > 12 ? b.name.slice(0, 12) : b.name,
      description: "Manage leads and conversations",
      start_url: "/",
      display: "standalone",
      // Installed app: system bars and splash match the app surface, not a coloured strip
      background_color: "#f7f8fb",
      theme_color: "#f7f8fb",
      orientation: "portrait-primary",
      icons,
    }),
    { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-cache" } }
  );
}
