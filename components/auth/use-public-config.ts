"use client";

import { useEffect, useState } from "react";
import { MODULE_IDS } from "@/lib/modules";

export type PublicConfig = { brandName: string; brandColor: string; logoUrl: string; soundUrl: string; vapidPublicKey: string; whatsappEnabled: boolean; modules: string[]; licensed?: string[]; cardView: string };

const FALLBACK: PublicConfig = {
  brandName: process.env.NEXT_PUBLIC_BRAND_NAME || "DBS Easy Business Suite",
  brandColor: process.env.NEXT_PUBLIC_BRAND_COLOR || "#2563eb",
  logoUrl: process.env.NEXT_PUBLIC_BRAND_LOGO_URL || "",
  soundUrl: "",
  vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "",
  whatsappEnabled: false,
  modules: MODULE_IDS,
  cardView: "",
};

let cache: Promise<PublicConfig> | null = null;
let resolved: PublicConfig | undefined;

const EVENT = "public-config-changed";

function fetchConfig(): Promise<PublicConfig> {
  if (!cache) {
    cache = fetch("/api/public-config")
      .then((r) => (r.ok ? r.json() : FALLBACK))
      .then((d) => ({ ...FALLBACK, ...Object.fromEntries(Object.entries(d).filter(([, v]) => v)) }))
      .catch(() => FALLBACK)
      .then((c) => (resolved = c));
  }
  return cache;
}

/** Call after saving branding so every mounted component (e.g. the sidebar) updates. */
export function refreshPublicConfig() {
  cache = null;
  resolved = undefined;
  window.dispatchEvent(new Event(EVENT));
}

export function usePublicConfig() {
  const [cfg, setCfg] = useState<PublicConfig>(resolved ?? FALLBACK);
  const [loaded, setLoaded] = useState(resolved !== undefined);
  useEffect(() => {
    let alive = true;
    const update = () => fetchConfig().then((c) => { if (alive) { setCfg(c); setLoaded(true); } });
    update();
    window.addEventListener(EVENT, update);
    return () => {
      alive = false;
      window.removeEventListener(EVENT, update);
    };
  }, []);
  return { ...cfg, loaded };
}
