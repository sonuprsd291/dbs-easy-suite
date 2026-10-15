"use client";

import { useEffect } from "react";
import { usePublicConfig } from "@/components/auth/use-public-config";

/** Uses the branding logo (Settings → Branding) as the browser tab icon and home-screen icon. */
export function BrandIcon() {
  const { logoUrl } = usePublicConfig();
  useEffect(() => {
    if (!logoUrl) return;
    const set = (rel: string, attrs: Record<string, string> = {}) => {
      document.head.querySelectorAll(`link[rel="${rel}"]`).forEach((l) => l.remove());
      const link = document.createElement("link");
      link.rel = rel;
      link.href = logoUrl;
      Object.entries(attrs).forEach(([k, v]) => link.setAttribute(k, v));
      document.head.appendChild(link);
    };
    set("icon");
    set("shortcut icon");
    set("apple-touch-icon");
  }, [logoUrl]);
  return null;
}
