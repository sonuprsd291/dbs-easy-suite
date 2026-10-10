import webpush from "web-push";
import db from "@/lib/db";

let _configured = false;

function ensureConfigured() {
  if (_configured) return;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const email = process.env.VAPID_EMAIL || "mailto:admin@example.com";
  if (!pub || !priv) return;
  webpush.setVapidDetails(email, pub, priv);
  _configured = true;
}

export async function sendPushToAll(payload: { title: string; body: string; url?: string }) {
  ensureConfigured();
  if (!_configured) return;

  const subs = db.pushSubscription.findAll();
  if (subs.length === 0) return;

  const json = JSON.stringify(payload);

  await Promise.allSettled(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          json
        );
      } catch (err: unknown) {
        // Remove expired/invalid subscriptions (410 Gone)
        const status = (err as { statusCode?: number })?.statusCode;
        if (status === 410 || status === 404) {
          db.pushSubscription.delete(sub.endpoint);
        } else {
          console.warn("[push] send failed:", err);
        }
      }
    })
  );
}
