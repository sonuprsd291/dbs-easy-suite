"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { appAt } from "@/lib/apps";
import { usePublicConfig } from "@/components/auth/use-public-config";

/**
 * Uses the branding logo (Settings → Company profile) as the browser tab icon and home-screen icon.
 * Inside an app the tab keeps that app's own icon (set in its layout), so several open apps can be told apart.
 * Never removes <head> nodes: React/Next own some of them, and deleting those breaks navigation
 * ("Cannot read properties of null (reading 'removeChild')"). We only add our own tags and
 * change the href of the existing apple-touch-icon.
 */
export function BrandIcon() {
  const { logoUrl, brandName } = usePublicConfig();
  const inApp = !!appAt(usePathname());
  // The tab title follows the name set in Settings (inside the apps, TabTitle adds the page)
  useEffect(() => { if (brandName && !document.documentElement.dataset.tabTitle) document.title = brandName; }, [brandName]);
  useEffect(() => {
    if (!logoUrl || inApp) return;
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
  }, [logoUrl, inApp]);
  return null;
}
