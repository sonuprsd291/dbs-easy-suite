"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

export type PublicConfig = { brandName: string; brandColor: string; logoUrl: string; soundUrl: string; vapidPublicKey: string; whatsappEnabled: boolean; modules: string[]; licensed?: string[]; cardView: string; easy?: Record<string, string[]>; features?: Partial<Record<string, boolean>>; mobileMenu?: Partial<Record<string, { bar: string[]; more: string[]; hidden: string[] }>>; googleLogin?: boolean; plantSimple?: boolean; demo?: { email: string; password: string; cta: string } | null };

const FALLBACK: PublicConfig = {
  brandName: process.env.NEXT_PUBLIC_BRAND_NAME || "DBS Easy Business Suite",
  brandColor: process.env.NEXT_PUBLIC_BRAND_COLOR || "#2563eb",
  logoUrl: process.env.NEXT_PUBLIC_BRAND_LOGO_URL || "",
  soundUrl: "",
  vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "",
  whatsappEnabled: false,
  modules: ["core"],
  cardView: "",
};

let cache: Promise<PublicConfig> | null = null;
let resolved: PublicConfig | undefined;

const EVENT = "public-config-changed";
let subscribers = 0;
let refreshTimer: number | undefined;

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

function refreshWhenVisible() {
  if (document.visibilityState === "visible") refreshPublicConfig();
}

const noSub = () => () => {};

export function usePublicConfig() {
  // During hydration render what the server rendered (the defaults); the cached config shows right after
  const hydrated = useSyncExternalStore(noSub, () => true, () => false);
  const [cfg, setCfg] = useState<PublicConfig>(resolved ?? FALLBACK);
  const [loaded, setLoaded] = useState(resolved !== undefined);
  useEffect(() => {
    let alive = true;
    const update = () => fetchConfig().then((c) => { if (alive) { setCfg(c); setLoaded(true); } });
    update();
    window.addEventListener(EVENT, update);
    if (++subscribers === 1) {
      refreshTimer = window.setInterval(() => {
        if (document.visibilityState === "visible") refreshPublicConfig();
      }, 60_000);
      document.addEventListener("visibilitychange", refreshWhenVisible);
    }
    return () => {
      alive = false;
      window.removeEventListener(EVENT, update);
      if (--subscribers === 0) {
        window.clearInterval(refreshTimer);
        document.removeEventListener("visibilitychange", refreshWhenVisible);
      }
    };
  }, []);
  return hydrated ? { ...cfg, loaded } : { ...FALLBACK, loaded: false };
}
