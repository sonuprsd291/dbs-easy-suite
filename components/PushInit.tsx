"use client";

import { useEffect } from "react";
import { usePublicConfig } from "@/components/auth/use-public-config";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
}

export default function PushInit() {
  const { vapidPublicKey } = usePublicConfig();
  useEffect(() => {
    if (!vapidPublicKey) return;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;

    async function init() {
      try {
        const reg = await navigator.serviceWorker.register("/sw.js");
        await navigator.serviceWorker.ready;

        // Check permission — don't auto-prompt; only subscribe if already granted
        if (Notification.permission === "granted") {
          await subscribe(reg);
        }
      } catch (err) {
        console.warn("[push] sw registration failed:", err);
      }
    }

    async function subscribe(reg: ServiceWorkerRegistration) {
      try {
        const existing = await reg.pushManager.getSubscription();
        const sub = existing || await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey).buffer as ArrayBuffer,
        });
        await fetch("/api/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(sub.toJSON()),
        });
      } catch (err) {
        console.warn("[push] subscribe failed:", err);
      }
    }

    init();
  }, [vapidPublicKey]);

  return null;
}
