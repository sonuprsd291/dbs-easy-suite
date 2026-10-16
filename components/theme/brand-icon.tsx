"use client";

import { useEffect } from "react";
import { usePublicConfig } from "@/components/auth/use-public-config";

/**
 * Uses the branding logo (Settings → Branding) as the browser tab icon and home-screen icon.
 * Never removes <head> nodes: React/Next own some of them, and deleting those breaks navigation
 * ("Cannot read properties of null (reading 'removeChild')"). We only add our own tags and
 * change the href of the existing apple-touch-icon.
 */
export function BrandIcon() {
  const { logoUrl, brandName } = usePublicConfig();
  // The image is built once for everyone, so the tab title follows the name set in Settings
  useEffect(() => { if (brandName) document.title = brandName; }, [brandName]);
  useEffect(() => {
    if (!logoUrl) return;
    const mine: HTMLLinkElement[] = [];
    for (const rel of ["icon", "shortcut icon"]) {
      const link = document.createElement("link");
      link.rel = rel;
      link.href = logoUrl;
      link.setAttribute("data-brand-icon", "");
      document.head.appendChild(link);
      mine.push(link);
    }
    const apple = document.head.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    const prevApple = apple?.getAttribute("href") ?? null;
    apple?.setAttribute("href", logoUrl);
    return () => {
      mine.forEach((l) => l.parentNode?.removeChild(l));
      if (apple && prevApple) apple.setAttribute("href", prevApple);
    };
  }, [logoUrl]);
  return null;
}
