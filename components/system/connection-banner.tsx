"use client";

/**
 * A small pill at the bottom of the screen when the connection drops, and a brief "Back online" when it returns.
 * Also registers the service worker on every device, so a page opened while offline shows a proper screen
 * instead of the browser's dinosaur.
 */
import { useEffect, useRef, useState } from "react";
import { useOnline } from "@/components/system/status-screen";
import { WifiOff, Wifi } from "lucide-react";

export function ConnectionBanner() {
  const online = useOnline();
  // Shown briefly after the connection returns
  const [back, setBack] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  // Installed app (home screen): no swipe-from-the-edge back/forward. A swipe that starts at the screen's edge
  // is the browser's history gesture there, and it jumps pages away by accident.
  useEffect(() => {
    const installed = (navigator as unknown as { standalone?: boolean }).standalone || window.matchMedia("(display-mode: standalone)").matches;
    if (!installed) return;
    document.documentElement.classList.add("pwa");
    const EDGE = 18;
    const stop = (e: TouchEvent) => {
      const x = e.touches[0]?.clientX ?? EDGE;
      if (x < EDGE || x > window.innerWidth - EDGE) e.preventDefault();
    };
    document.addEventListener("touchstart", stop, { passive: false });
    return () => document.removeEventListener("touchstart", stop);
  }, []);

  useEffect(() => {
    if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("/sw.js").catch(() => {});
    const down = () => { window.clearTimeout(timer.current); setBack(false); };
    const up = () => {
      setBack(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setBack(false), 2500);
    };
    window.addEventListener("offline", down);
    window.addEventListener("online", up);
    return () => { window.removeEventListener("offline", down); window.removeEventListener("online", up); window.clearTimeout(timer.current); };
  }, []);

  if (online && !back) return null;
  const off = !online;
  return (
    <div role="status" aria-live="polite"
      className="fixed inset-x-0 z-[200] flex justify-center px-4 pointer-events-none conn-banner">
      <div className={`pointer-events-auto flex items-center gap-2.5 rounded-full pl-3 pr-4 py-2 text-sm font-medium shadow-lg ring-1 ${off
        ? "bg-slate-900 text-white ring-white/10 dark:bg-slate-800"
        : "bg-emerald-600 text-white ring-emerald-700/30"}`}>
        {off ? <WifiOff className="w-4 h-4 text-rose-300" /> : <Wifi className="w-4 h-4" />}
        {off ? <span>You&apos;re offline. <span className="text-white/70 font-normal">Changes won&apos;t save until you reconnect.</span></span> : "Back online"}
      </div>
    </div>
  );
}
