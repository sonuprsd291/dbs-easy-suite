"use client";

import { useEffect, useRef } from "react";

/**
 * Keeps the browser tab useful: "(2) Pipeline · CRM · DBS Easy Suite".
 * - The page part is the visible page heading (a lead's name, an invoice number…), else the menu item.
 * - The unread count goes first, and a red dot with the count is drawn on the tab icon.
 * Next.js puts the default title back on each navigation, so this re-applies it whenever it changes.
 */
export function TabTitle({ page, app, brand, unread, icon }: { page: string; app?: string; brand: string; unread: number; icon?: string | null }) {
  const want = useRef("");

  useEffect(() => {
    document.documentElement.dataset.tabTitle = "1";
    const heading = () => {
      // Routes stay mounted while hidden, so take the heading that's actually on screen
      for (const h of document.querySelectorAll<HTMLElement>(".page h1, main h1")) if (h.offsetParent !== null && h.textContent?.trim()) return h.textContent.trim();
      return "";
    };
    // Browsers collapse runs of spaces in document.title ("Ravi  Kumar" reads back as "Ravi Kumar"), so compare
    // the collapsed form; otherwise a name with a double space never "matches" and the title is set forever.
    const norm = (t: string) => t.replace(/\s+/g, " ").trim();
    let applied = 0, windowStart = Date.now();
    const apply = () => {
      // Safety net: never re-apply more than a few times a second, whatever the browser does to the title
      const now = Date.now();
      if (now - windowStart > 1000) { windowStart = now; applied = 0; }
      if (++applied > 5) return;
      const h = norm(heading());
      const name = h && h.length <= 60 ? h : page;
      const parts = [name, app && app !== name ? app : "", brand].filter(Boolean);
      want.current = norm(`${unread > 0 ? `(${unread > 99 ? "99+" : unread}) ` : ""}${[...new Set(parts)].join(" · ")}`);
      if (norm(document.title) !== want.current) document.title = want.current;
    };
    apply();
    // Headings arrive after data loads; Next.js may also reset the title after navigating
    const timers = [150, 600, 1500, 3000].map((ms) => setTimeout(apply, ms));
    const titleEl = document.querySelector("title");
    const obs = titleEl ? new MutationObserver(() => { if (norm(document.title) !== want.current) apply(); }) : null;
    if (titleEl) obs!.observe(titleEl, { childList: true, characterData: true, subtree: true });
    return () => { timers.forEach(clearTimeout); obs?.disconnect(); };
  }, [page, app, brand, unread]);

  // Unread count on the tab icon
  useEffect(() => {
    document.head.querySelectorAll("link[data-tab-badge]").forEach((l) => l.parentNode?.removeChild(l));
    if (unread <= 0) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    const draw = (withIcon: boolean) => {
      if (cancelled) return;
      try {
        const c = document.createElement("canvas"); c.width = c.height = 64;
        const g = c.getContext("2d"); if (!g) return;
        if (withIcon) g.drawImage(img, 0, 0, 64, 64);
        else { g.fillStyle = "#4f46e5"; g.beginPath(); g.roundRect(0, 0, 64, 64, 14); g.fill(); }
        const label = unread > 9 ? "9+" : String(unread);
        g.fillStyle = "#ef4444"; g.beginPath(); g.arc(46, 18, 18, 0, Math.PI * 2); g.fill();
        g.lineWidth = 3; g.strokeStyle = "#ffffff"; g.stroke();
        g.fillStyle = "#ffffff"; g.font = `bold ${label.length > 1 ? 20 : 24}px system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
        g.fillText(label, 46, 19);
        const link = document.createElement("link");
        link.rel = "icon"; link.type = "image/png"; link.href = c.toDataURL("image/png");
        link.setAttribute("data-tab-badge", "");
        document.head.appendChild(link);
      } catch { /* a cross-origin logo can't be drawn on: skip the dot */ }
    };
    img.onload = () => draw(true);
    img.onerror = () => draw(false);
    img.src = icon || "/favicon.ico?v=3";
    return () => { cancelled = true; document.head.querySelectorAll("link[data-tab-badge]").forEach((l) => l.parentNode?.removeChild(l)); };
  }, [unread, icon]);

  return null;
}
