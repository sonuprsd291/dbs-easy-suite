"use client";

import { useEffect } from "react";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { enablePush } from "@/lib/push-client";

/** Keeps this device's push subscription healthy: if notifications are already allowed, (re)subscribe quietly on every load. */
export default function PushInit() {
  const { vapidPublicKey } = usePublicConfig();
  useEffect(() => {
    if (!vapidPublicKey || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    enablePush(vapidPublicKey, false).then((r) => { if (!r.ok) console.warn("[push]", r.error); });
  }, [vapidPublicKey]);
  return null;
}
