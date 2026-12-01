import { NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { getBrand } from "@/lib/config";

/** PWA manifest built from Settings → Company profile, so the installed app uses your name, colour and logo. */
export async function GET() {
  await connection();
  const b = getBrand();
  const mime = db.settings.get("logo.mime") || "image/png";
  const icons = b.logoUrl
    ? [
        { src: b.logoUrl, sizes: "any", type: mime, purpose: "any" },
        { src: b.logoUrl, sizes: "512x512", type: mime, purpose: "maskable" },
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
