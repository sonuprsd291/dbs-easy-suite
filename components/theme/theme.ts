"use client";

import { useEffect, useState } from "react";

export type ThemePref = "light" | "dark" | "system";
import { THEME_STORAGE_KEY as KEY } from "./init-script";
const EVENT = "crm-theme-change";

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function systemIsDark() {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyTheme(pref: ThemePref = getThemePref()) {
  const dark = pref === "dark" || (pref === "system" && systemIsDark());
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
  // Phone status and navigation bars follow the app's background
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0a0f1c" : "#f7f8fb");
}

export function setThemePref(pref: ThemePref) {
  try {
    if (pref === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    /* storage blocked — still apply for this page */
  }
  applyTheme(pref);
  window.dispatchEvent(new Event(EVENT));
}

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>("system");
  useEffect(() => {
    const sync = () => setPref(getThemePref());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return { pref, setTheme: setThemePref };
}
