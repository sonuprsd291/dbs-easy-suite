"use client";

import { useEffect } from "react";
import { applyTheme, getThemePref } from "./theme";

/** Follows OS light/dark changes (when set to System) and changes made in other tabs. */
export function ThemeSync() {
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystem = () => { if (getThemePref() === "system") applyTheme("system"); };
    const onStorage = (e: StorageEvent) => { if (e.key === "crm-theme") applyTheme(); };
    mq.addEventListener("change", onSystem);
    window.addEventListener("storage", onStorage);
    return () => {
      mq.removeEventListener("change", onSystem);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return null;
}
