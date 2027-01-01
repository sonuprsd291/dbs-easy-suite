/**
 * Each app in its own window. On a computer, going from one app to another (or Home) opens that app's own tab, or its
 * installed window when it has one, and comes back to it next time instead of piling up tabs. On phones everything
 * stays in place. Pages shared by every app (contacts, settings, chat) open wherever you are.
 */
import { APPS, appAt, type AppId } from "@/lib/apps";

/** What a window is for: one app, or Home with all of them */
export type WindowKind = AppId | "home";

const TAB_KEY = "suite.tab"; // sessionStorage: what this tab is for
const INSTALLED_KEY = "pwa.installed"; // localStorage: apps opened as an installed window on this computer
export const LOCK_KEY = "pwa.app"; // sessionStorage: the installed app this window belongs to
const HOME = "/apps";

type SuiteWindow = Window & { suiteDirty?: boolean };

export const isKind = (v: unknown): v is WindowKind => v === "home" || APPS.some((a) => a.id === v);

/** The window a page belongs in; null for shared pages */
export const kindOf = (pathname: string): WindowKind | null => (pathname === "/" || pathname === HOME ? "home" : appAt(pathname));
export const homeOf = (k: WindowKind) => (k === "home" ? HOME : APPS.find((a) => a.id === k)!.home);

/** What this tab is for: from its page, else (on a shared page) what it was opened for */
export function tabKind(): WindowKind | null {
  if (typeof window === "undefined") return null;
  const here = kindOf(window.location.pathname);
  if (here) return here;
  try { const v = sessionStorage.getItem(TAB_KEY); return isKind(v) ? v : null; } catch { return null; }
}

/** Called on every page change: remembers what this tab is for, and names it so other tabs can come back to it */
export function markTab(pathname: string) {
  (window as SuiteWindow).suiteDirty = false;
  const k = kindOf(pathname);
  if (!k) return;
  try { sessionStorage.setItem(TAB_KEY, k); } catch { /* storage off */ }
  if ((!window.name || window.name.startsWith("dbs-")) && window.name !== `dbs-${k}` && !window.name.startsWith(`dbs-${k}-`)) window.name = `dbs-${k}`;
}

/** Something was typed on this page: other tabs must not take it somewhere else */
export const markDirty = () => { (window as SuiteWindow).suiteDirty = true; };
export const isDirty = () => !!(window as SuiteWindow).suiteDirty;

export function installedApps(): WindowKind[] {
  try { const v = JSON.parse(localStorage.getItem(INSTALLED_KEY) ?? "[]"); return Array.isArray(v) ? v.filter(isKind) : []; } catch { return []; }
}
export function setInstalled(k: WindowKind, on: boolean) {
  const had = installedApps();
  if (had.includes(k) === on) return;
  try { localStorage.setItem(INSTALLED_KEY, JSON.stringify(on ? [...had, k] : had.filter((x) => x !== k))); } catch { /* storage off */ }
}

/** A computer with a mouse: apps get their own windows. Phones and tablets stay in one. */
export const ownWindows = () => typeof window !== "undefined" && window.matchMedia("(min-width: 768px) and (pointer: fine)").matches;

/** Should a link to `url` leave the tab it's in? Returns the window it belongs in, or null to open it here. */
export function otherWindow(url: URL, current: WindowKind | null): WindowKind | null {
  const k = kindOf(url.pathname);
  return k && current && k !== current ? k : null;
}

/** A named tab to itself. The blank tab starts with a copy of this one's session storage, so drop what makes it an installed window. */
function openNamed(href: string, name: string): boolean {
  const w = window.open("", name);
  if (!w) return false;
  try { w.sessionStorage.removeItem(LOCK_KEY); } catch { /* storage off */ }
  w.location.replace(href);
  return true;
}

/** Opens a page in its app's own window. False = not needed, or the browser blocked it: open it here as usual. Call from a click or key press. */
export function openInAppWindow(href: string): boolean {
  if (!ownWindows()) return false;
  const url = new URL(href, window.location.href);
  if (url.origin !== window.location.origin) return false;
  const kind = otherWindow(url, tabKind());
  if (!kind) return false;
  // Installed: a plain new window is what the browser hands to the installed app (pwa-app.tsx takes it from there)
  if (installedApps().includes(kind) && !url.searchParams.has("install")) {
    url.searchParams.set("pwa", kind);
    window.open(url.href, "_blank", "noopener"); // always returns null, so a block can't be seen; it comes from a click, which browsers allow
    return true;
  }
  const name = `dbs-${kind}`;
  const w = window.open("", name) as SuiteWindow | null;
  if (!w) return false;
  let at: URL | null = null, dirty = false;
  try { at = w.location.href === "about:blank" ? null : new URL(w.location.href); dirty = !!w.suiteDirty; } catch { dirty = true; /* that tab went to another site */ }
  if (!at && !dirty) return openNamed(url.href, name);
  const same = at && at.pathname === url.pathname && at.search === url.search;
  const justOpen = url.pathname === homeOf(kind) && !url.search && at && kindOf(at.pathname) === kind; // "open CRM": back to where you were in it
  if (same || justOpen) { w.focus(); return true; }
  if (dirty) return openNamed(url.href, `${name}-${Date.now()}`); // half-typed work stays put
  w.location.assign(url.href);
  w.focus();
  return true;
}
