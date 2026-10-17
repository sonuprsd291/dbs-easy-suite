/** Browser-side helpers for web push. Safe to import from client components only. */

export type PushState = "unsupported" | "denied" | "off" | "on";

function keyBytes(b64: string): Uint8Array {
  const padded = (b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from([...atob(padded)].map((c) => c.charCodeAt(0)));
}

const same = (a: ArrayBuffer | null, b: Uint8Array) => {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
};

export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** True on iPhone/iPad when the page is open in Safari instead of the installed app (push only works installed). */
export function needsInstall(): boolean {
  if (typeof navigator === "undefined") return false;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = (navigator as unknown as { standalone?: boolean }).standalone || window.matchMedia("(display-mode: standalone)").matches;
  return ios && !standalone;
}

export async function getPushState(): Promise<{ state: PushState; endpoint?: string }> {
  if (!pushSupported()) return { state: "unsupported" };
  if (Notification.permission === "denied") return { state: "denied" };
  try {
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    const sub = await reg?.pushManager.getSubscription();
    if (sub && Notification.permission === "granted") return { state: "on", endpoint: sub.endpoint };
  } catch { /* fall through */ }
  return { state: "off" };
}

/**
 * Registers the service worker and subscribes this device, then tells the server.
 * Replaces a subscription made with a different key (it would be rejected by the push service).
 * `prompt: false` only repairs a device that already allowed notifications.
 */
export async function enablePush(vapidKey: string, prompt = true): Promise<{ ok: true; endpoint: string } | { ok: false; error: string }> {
  if (!pushSupported()) return { ok: false, error: needsInstall() ? "On iPhone, add this app to your Home Screen first, then open it from there." : "This browser doesn't support notifications." };
  if (!vapidKey) return { ok: false, error: "Notifications aren't ready on the server yet. Try again in a minute." };
  try {
    if (Notification.permission === "default" && prompt) await Notification.requestPermission();
    if (Notification.permission === "denied") return { ok: false, error: "Notifications are blocked for this site. Allow them in your browser's site settings, then try again." };
    if (Notification.permission !== "granted") return { ok: false, error: "Notifications weren't allowed." };
    const reg = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    const key = keyBytes(vapidKey);
    let sub = await reg.pushManager.getSubscription();
    if (sub && !same(sub.options?.applicationServerKey ?? null, key)) { await sub.unsubscribe().catch(() => {}); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key.buffer as ArrayBuffer });
    const r = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
    if (!r.ok) return { ok: false, error: "The server didn't accept this device. Sign in again and retry." };
    return { ok: true, endpoint: sub.endpoint };
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.message ? e.message : "Could not turn on notifications." };
  }
}
