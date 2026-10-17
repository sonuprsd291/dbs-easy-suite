// Service worker: shows push notifications and opens the right page when one is tapped.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data ? event.data.text() : "" }; }
  const url = data.url || "/";
  event.waitUntil(
    self.registration.showNotification(data.title || "New notification", {
      body: data.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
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
      for (const client of clients) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          return client.focus().then((c) => (c && "navigate" in c ? c.navigate(target) : undefined));
        }
      }
      return self.clients.openWindow ? self.clients.openWindow(target) : undefined;
    })
  );
});
