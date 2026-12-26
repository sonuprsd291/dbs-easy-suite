import { APPS } from "@/lib/apps";
import db from "@/lib/db";

/**
 * App icons made from the logo in Settings → Company profile, for push notifications, the installed app and the home screen.
 * - icon: the logo centred on a white square (what a native app's icon looks like in a notification)
 * - maskable: the same with a wider margin, so Android's round/squircle crop never cuts the logo
 * - badge: a one-colour silhouette for Android's status bar (it only uses the shape), from the logo's transparent
 *   background, or a bell when the logo has none
 * Returns null when there's no uploaded logo or it can't be drawn (ICO, or the image library isn't installed): callers fall back
 * to the built-in icon.
 */
export type IconKind = "icon" | "maskable" | "badge";
export const ICON_SIZES = [72, 96, 128, 180, 192, 256, 512] as const;

const BELL = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="96" height="96"><path fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>`;

const cache = new Map<string, Buffer | null>();

type Sharp = typeof import("sharp").default;
let sharpMod: Promise<Sharp | null> | null = null;
const loadSharp = () => (sharpMod ??= import("sharp").then((m) => (m.default ?? m) as unknown as Sharp).catch(() => null));

/** Changes whenever a new logo is uploaded (the logo URL carries ?v=<time>), so cached icons are replaced. */
export function brandIconVersion() {
  return (db.settings.get("brand.logoUrl") || "").split("v=")[1] || "0";
}

/** The app icons' version: bump when public/pwa is redrawn, so phones fetch the new pictures. */
export const APP_ICON_V = "2";

/**
 * Icon and status-bar badge for a push notification. A notification that opens an app (CRM, Invoice, …) uses that
 * app's own icon and symbol, like a native app; anything else uses the company logo.
 */
export function pushIcons(url?: string) {
  const app = url ? APPS.find((a) => a.prefixes.some((p) => url === p || url.startsWith(p + "/") || url.startsWith(p + "?") || url.startsWith(p + "#"))) : null;
  if (app) return { icon: `/pwa/${app.id}-192.png?v=${APP_ICON_V}`, badge: `/pwa/${app.id}-badge.png?v=${APP_ICON_V}` };
  const v = brandIconVersion();
  return { icon: `/api/brand/icon?k=icon&s=192&v=${v}`, badge: `/api/brand/icon?k=badge&s=96&v=${v}` };
}

export async function brandIcon(kind: IconKind, size: number): Promise<Buffer | null> {
  const data = db.settings.get("logo.data");
  const mime = db.settings.get("logo.mime") || "";
  const key = `${brandIconVersion()}:${kind}:${size}`;
  if (cache.has(key)) return cache.get(key)!;
  let out: Buffer | null = null;
  try {
    const sharp = await loadSharp();
    if (sharp) out = await draw(sharp, kind, size, data && !/icon/.test(mime) ? Buffer.from(data, "base64") : null);
  } catch (e) {
    console.warn("[brand-icon] couldn't draw the icon:", e);
  }
  if (cache.size > 64) cache.clear();
  cache.set(key, out);
  return out;
}

async function draw(sharp: Sharp, kind: IconKind, size: number, logo: Buffer | null): Promise<Buffer | null> {
  if (kind === "badge") {
    if (logo) {
      const inner = Math.round(size * 0.84);
      const { data, info } = await sharp(logo, { density: 300 }).resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
      // Only a logo with a see-through background has a shape to show; a solid one would be a plain white square
      const clear = data.reduce((n, a) => n + (a < 32 ? 1 : 0), 0) / data.length;
      if (clear > 0.2) {
        const white = await sharp({ create: { width: inner, height: inner, channels: 3, background: "#ffffff" } })
          .joinChannel(data, { raw: { width: info.width, height: info.height, channels: 1 } }).png().toBuffer();
        return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
          .composite([{ input: white, gravity: "center" }]).png().toBuffer();
      }
    }
    return sharp(Buffer.from(BELL), { density: Math.ceil((72 * size) / 96) }).resize(size, size).png().toBuffer();
  }
  if (!logo) return null;
  const inner = Math.round(size * (kind === "maskable" ? 0.62 : 0.78));
  const img = await sharp(logo, { density: 300 }).resize(inner, inner, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 0 } }).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: "#ffffff" } })
    .composite([{ input: img, gravity: "center" }]).flatten({ background: "#ffffff" }).png().toBuffer();
}
