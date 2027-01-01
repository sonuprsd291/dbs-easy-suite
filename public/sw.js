// Service worker: shows push notifications and opens the right page when one is tapped,
// and shows a friendly "You're offline" page instead of the browser's error when a page can't load.

const OFFLINE_CACHE = "offline-v1";
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(OFFLINE_CACHE).then((c) => c.add(new Request(OFFLINE_URL, { cache: "reload" }))).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("offline-") && k !== OFFLINE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.registration.navigationPreload?.enable().catch(() => {}))
      .then(() => self.clients.claim())
  );
});

// Page loads only: always go to the network (nothing is served stale); fall back to the offline page if it fails
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.mode !== "navigate" || req.method !== "GET") return;
  event.respondWith((async () => {
    try {
      const res = (await event.preloadResponse) || (await fetch(req));
      // The server is down or restarting (proxy answers 502/503/504): same friendly page, which retries by itself
      if ([502, 503, 504].includes(res.status)) return (await caches.match(OFFLINE_URL)) || res;
      return res;
    } catch {
      return (await caches.match(OFFLINE_URL)) || Response.error();
    }
  })());
});

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data ? event.data.text() : "" }; }
  const url = data.url || "/";
  event.waitUntil(
    self.registration.showNotification(data.title || "New notification", {
      body: data.body || "",
      // The company logo, like a native app; the badge is the one-colour status-bar shape Android needs
      icon: data.icon || "/api/brand/icon?k=icon&s=192",
      badge: data.badge || "/api/brand/icon?k=badge&s=96",
      // one notification per page, so a chat or lead doesn't pile up, while different ones stay separate
      tag: `${data.kind || "alert"}:${url}`,
      renotify: true,
      vibrate: [120, 60, 120],
      timestamp: Date.now(),
      data: { url },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      // Apps can be installed one by one (HR, CRM…): an HR alert opens in the HR window when there is one
      const section = (u) => new URL(u).pathname.split("/")[1] || "";
      const mine = clients.filter((c) => new URL(c.url).origin === self.location.origin && "focus" in c);
      // No window for that app: use Home or a shared page's window, never one that's busy with another app
      const APP = ["crm", "invoicing", "projects", "accounts", "inventory", "hr", "email", "calendar", "whatsapp"];
      const client = mine.find((c) => section(c.url) === section(target)) || (APP.includes(section(target)) ? mine.find((c) => !APP.includes(section(c.url))) : mine[0]);
      if (client) return client.focus().then((c) => (c && "navigate" in c ? c.navigate(target) : undefined));
      return self.clients.openWindow ? self.clients.openWindow(target) : undefined;
    })
  );
});
