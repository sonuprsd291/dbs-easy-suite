import webpush from "web-push";
import db from "@/lib/db";
import { isPushEndpoint } from "@/lib/push-endpoint";
import { pushIcons } from "@/lib/brand-icon";
import { ensurePushKeys, getPushConfig } from "@/lib/config";

let _configured = false;
let _configuredKey = "";

function ensureConfigured() {
  ensurePushKeys();
  const cfg = getPushConfig();
  const cacheKey = cfg.publicKey + cfg.privateKey;
  if (_configured && _configuredKey === cacheKey) return;
  if (!cfg.publicKey || !cfg.privateKey) { _configured = false; return; }
  webpush.setVapidDetails(cfg.email || "mailto:admin@example.com", cfg.publicKey, cfg.privateKey);
  _configured = true;
  _configuredKey = cacheKey;
}

export async function sendPushToAll(payload: { title: string; body: string; url?: string }) {
  ensureConfigured();
  if (!_configured) return;

  const subs = db.pushSubscription.findForUsers(db.user.findAll().filter((user) => user.active).map((user) => user.id))
    .filter((sub) => isPushEndpoint(sub.endpoint));
  if (subs.length === 0) return;

  const json = JSON.stringify({ ...payload, ...pushIcons(payload.url) });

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
