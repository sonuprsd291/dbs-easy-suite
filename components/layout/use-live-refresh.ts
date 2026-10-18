"use client";

import { useEffect, useRef } from "react";

/** Fired when something new has just arrived (a notification), so open pages can reload straight away. */
export const LIVE_EVENT = "crm:data-changed";

/**
 * Keeps a page current without a reload: checks a tiny fingerprint every few seconds (only while the tab
 * is visible) and calls `onChange` when leads or stages changed. Also reloads at once on a new notification
 * and when the tab comes back into view. Skips while `paused` (e.g. mid-drag).
 */
export function useLiveRefresh(onChange: () => void, paused = false, everyMs = 5000) {
  const cb = useRef(onChange); cb.current = onChange;
  const hold = useRef(paused); hold.current = paused;
  useEffect(() => {
    let last: string | null = null;
    let busy = false;
    const check = async (force = false) => {
      if (busy || hold.current || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const r = await fetch("/api/pipeline/version", { cache: "no-store" });
        if (!r.ok) return;
        const { v } = await r.json();
        if (last !== null && (v !== last || force)) cb.current();
        last = v;
      } catch { /* offline: try again next tick */ } finally { busy = false; }
    };
    check();
    const t = setInterval(() => check(), everyMs);
    const onEvt = () => { setTimeout(() => check(true), 400); };
    const onVis = () => { if (document.visibilityState === "visible") check(true); };
    window.addEventListener(LIVE_EVENT, onEvt);
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); window.removeEventListener(LIVE_EVENT, onEvt); document.removeEventListener("visibilitychange", onVis); };
  }, [everyMs]);
}
