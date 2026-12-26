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
    const mask = logo ? await silhouette(sharp, logo, Math.round(size * 0.84)) : null;
    if (mask) {
      return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
        .composite([{ input: mask, gravity: "center" }]).png().toBuffer();
    }
    return sharp(Buffer.from(BELL), { density: Math.ceil((72 * size) / 96) }).resize(size, size).png().toBuffer();
  }
  if (!logo) return null;
  const inner = Math.round(size * (kind === "maskable" ? 0.62 : 0.78));
  const img = await sharp(logo, { density: 300 }).resize(inner, inner, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 0 } }).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: "#ffffff" } })
    .composite([{ input: img, gravity: "center" }]).flatten({ background: "#ffffff" }).png().toBuffer();
}

/**
 * The logo as a white shape on a see-through background, for Android's status bar (it only uses the shape).
 * A logo with a transparent background keeps its own outline. A logo on a solid background (a JPG, a coloured
 * square) has that background colour taken out, so the mark or the letters show. Null when no clear shape comes out.
 */
async function silhouette(sharp: Sharp, logo: Buffer, inner: number): Promise<Buffer | null> {
  const { data, info } = await sharp(logo, { density: 300 }).resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, n = W * H;
  const px = (i: number) => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]];
  const alphaMask = Buffer.alloc(n);
  let clear = 0;
  for (let i = 0; i < n; i++) { const a = data[i * 4 + 3]; alphaMask[i] = a; if (a < 32) clear++; }
  let mask: Buffer | null = null;
  if (clear / n > 0.2) {
    mask = alphaMask;
  } else {
    // Solid background: the colour in the corners is the background; anything clearly different is the mark
    const corners = [0, W - 1, (H - 1) * W, H * W - 1].map(px);
    const bg = [0, 1, 2].map((c) => corners.reduce((s, p) => s + p[c], 0) / 4);
    mask = Buffer.alloc(n);
    for (let i = 0; i < n; i++) {
      const [r, g, b, a] = px(i);
      const d = Math.sqrt((r - bg[0]) ** 2 + (g - bg[1]) ** 2 + (b - bg[2]) ** 2);
      mask[i] = a < 32 ? 0 : Math.max(0, Math.min(255, Math.round((d - 40) * 4)));
    }
  }
  let on = 0;
  for (let i = 0; i < n; i++) if (mask[i] > 127) on++;
  if (on / n < 0.02 || on / n > 0.85) return null; // nothing there, or still a filled block
  const shape = await sharp({ create: { width: W, height: H, channels: 3, background: "#ffffff" } })
    .joinChannel(mask, { raw: { width: W, height: H, channels: 1 } }).png().toBuffer();
  // Fill the space: trim the empty edges, then fit back into the inner box
  const trimmed = await sharp(shape).trim({ threshold: 1 }).toBuffer().catch(() => shape);
  return sharp(trimmed).resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
}
