"use client";

import { useCallback, useSyncExternalStore } from "react";

const KEY = "crm.sidebar.collapsed";
const EVENT = "crm:sidebar";

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener("storage", cb); };
}
function read() {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}

/** Desktop sidebar collapsed (icons only) state, remembered per browser and shared across pages. */
export function useSidebarCollapsed(): [boolean, (v: boolean) => void] {
  const collapsed = useSyncExternalStore(subscribe, read, () => false);
  const set = useCallback((v: boolean) => {
    try { localStorage.setItem(KEY, v ? "1" : "0"); } catch {}
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [collapsed, set];
}
