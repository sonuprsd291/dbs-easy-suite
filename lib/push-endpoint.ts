const PROVIDERS = new Set(["fcm.googleapis.com", "android.googleapis.com", "updates.push.services.mozilla.com", "push.services.mozilla.com"]);

/** Subscribe and send only to supported browser push services. */
export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 4096 || !value.startsWith("https://") || /[\\\x00-\x20]/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && !url.hash
      && (PROVIDERS.has(url.hostname) || url.hostname.endsWith(".push.apple.com") || url.hostname.endsWith(".notify.windows.com"));
  } catch { return false; }
}

function keyBytes(value: unknown, bytes: number): Buffer | null {
  if (typeof value !== "string" || value.length > 100 || !/^[A-Za-z0-9_-]+={0,2}$/.test(value)) return null;
  const result = Buffer.from(value, "base64url");
  return result.length === bytes && result.toString("base64url") === value.replace(/=+$/, "") ? result : null;
}

export function pushKeys(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const keys = value as { p256dh?: unknown; auth?: unknown };
  const publicKey = keyBytes(keys.p256dh, 65);
  const auth = keyBytes(keys.auth, 16);
  if (!publicKey || publicKey[0] !== 4 || !auth) return null;
  return { p256dh: publicKey.toString("base64url"), auth: auth.toString("base64url") };
}
