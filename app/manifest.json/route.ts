import { NextRequest, NextResponse, connection } from "next/server";
import { APPS, APP_ICON_V, enabledApps } from "@/lib/apps";
import db from "@/lib/db";
import { getBrand } from "@/lib/config";
import { brandIconVersion } from "@/lib/brand-icon";
import { appScope, suiteScope } from "@/lib/pwa-scope";
import { enabledModules } from "@/lib/licence";

/** Android shows about 12 characters of the app name: cut at a whole word ("DBS Easy Business Suite" → "DBS Easy"), never mid-word. */
function shortName(name: string) {
  const n = name.trim();
  if (n.length <= 12) return n;
  let out = "";
  for (const w of n.split(/\s+/)) { if ((out ? out.length + 1 : 0) + w.length > 12) break; out = out ? `${out} ${w}` : w; }
  return out || n.slice(0, 12);
}

const DEFAULT_BRANDS = ["DBS Easy Business Suite", "DBS EasyCRM", ""];

/**
 * PWA manifest built from Settings → Company profile, so the installed app uses your name, colour and logo.
 * `?app=hr` is one app on its own (like Zoho People next to Zoho CRM): its own name, icon and start page, same login.
 * Each has its own `id`, so a phone can have the whole suite and any single apps installed side by side.
 */
export async function GET(req: NextRequest) {
  await connection();
  const b = getBrand();
  const ua = req.headers.get("user-agent") ?? "";
  const headers = { "Content-Type": "application/manifest+json", "Cache-Control": "no-cache", Vary: "User-Agent" };
  const one = APPS.find((a) => a.id === req.nextUrl.searchParams.get("app"));
  if (one) {
    const name = DEFAULT_BRANDS.includes(b.name.trim()) ? one.name : `${b.name} ${one.short}`;
    return new NextResponse(
      JSON.stringify({
        id: `/?app=${one.id}`,
        name,
        short_name: one.short,
        description: one.tagline,
        start_url: `${one.home}?pwa=${one.id}`,
        scope: appScope(one, ua),
        display: "standalone",
        // Opened again from Home or a link: the open window is used (components/system/pwa-app.tsx shows the page asked for)
        launch_handler: { client_mode: "focus-existing" },
        background_color: "#f7f8fb",
        theme_color: "#f7f8fb",
        orientation: "portrait-primary",
        icons: [
          { src: `/pwa/${one.id}-192.png?v=${APP_ICON_V}`, sizes: "192x192", type: "image/png", purpose: "any" },
          { src: `/pwa/${one.id}-512.png?v=${APP_ICON_V}`, sizes: "512x512", type: "image/png", purpose: "any" },
          { src: `/pwa/${one.id}-512.png?v=${APP_ICON_V}`, sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      }),
      { headers }
    );
  }
  const suite = suiteScope(ua, enabledApps(enabledModules()).length);
  // An uploaded logo becomes a proper square app icon (white tile, safe margin for round masks); otherwise the built-in one
  const v = brandIconVersion();
  const icons = db.settings.get("logo.data")
    ? [
        { src: `/api/brand/icon?k=icon&s=192&v=${v}`, sizes: "192x192", type: "image/png", purpose: "any" },
        { src: `/api/brand/icon?k=icon&s=512&v=${v}`, sizes: "512x512", type: "image/png", purpose: "any" },
        { src: `/api/brand/icon?k=maskable&s=512&v=${v}`, sizes: "512x512", type: "image/png", purpose: "maskable" },
      ]
    : [
        { src: "/icon-192.png?v=4", sizes: "192x192", type: "image/png", purpose: "any maskable" },
        { src: "/icon-512.png?v=4", sizes: "512x512", type: "image/png", purpose: "any maskable" },
      ];
  return new NextResponse(
    JSON.stringify({
      id: "/",
      name: b.name,
      short_name: shortName(b.name),
      description: "Manage leads and conversations",
      ...suite,
      display: "standalone",
      // Installed app: system bars and splash match the app surface, not a coloured strip
      background_color: "#f7f8fb",
      theme_color: "#f7f8fb",
      orientation: "portrait-primary",
      icons,
    }),
    { headers }
  );
}
