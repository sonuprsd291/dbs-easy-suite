import { NextRequest, NextResponse, connection } from "next/server";
import { brandIcon, ICON_SIZES, type IconKind } from "@/lib/brand-icon";

/**
 * Public: the app icon made from the uploaded logo (?k=icon|maskable|badge&s=192). Used by push notifications,
 * the installed app and the home-screen icon. Without a logo it sends the built-in icon.
 */
export async function GET(req: NextRequest) {
  await connection();
  const p = req.nextUrl.searchParams;
  const kind: IconKind = p.get("k") === "badge" ? "badge" : p.get("k") === "maskable" ? "maskable" : "icon";
  const want = Number(p.get("s")) || (kind === "badge" ? 96 : 192);
  const size = ICON_SIZES.find((s) => s >= want) ?? 512;
  const png = await brandIcon(kind, size);
  // Relative, so it's right behind any proxy
  // The status-bar badge must be a one-colour shape, never the full-colour icon (Android would draw a square)
  if (!png) return new NextResponse(null, { status: 307, headers: { Location: kind === "badge" ? "/badge-96.png" : size > 192 ? "/icon-512.png?v=3" : "/icon-192.png?v=3" } });
  return new NextResponse(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      // The URL carries ?v=<logo version> where it matters; a day is short enough for the rest
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
