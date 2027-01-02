"use client";

/**
 * Each app can be installed on its own (like Zoho People next to Zoho CRM): its own name, icon and start page, with
 * the same login and data. The page offers the right app to install, and an app opened from its own icon stays in it.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Download, Share, SquarePlus, X } from "lucide-react";
import { APPS, APP_ICON_V, appAt, appsForUser, type AppId } from "@/lib/apps";
import { LOCK_KEY as KEY, homeOf, installedApps, isDirty, isKind, kindOf, markDirty, markTab, openInAppWindow, setInstalled, type WindowKind } from "@/lib/app-window";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { usePublicConfig } from "@/components/auth/use-public-config";

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

/** Opened as an installed app (home-screen icon / app window), not a browser tab */
export function isStandalone() {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

function readLocked(): AppId | null {
  try {
    const v = sessionStorage.getItem(KEY);
    return APPS.some((a) => a.id === v) ? (v as AppId) : null;
  } catch { return null; }
}

/** The app this installed window belongs to; null in the browser and in the whole-suite app */
export function useLockedApp(): AppId | null {
  return useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, readLocked, () => null);
}

/** Apps known to be installed on this computer or phone (from this browser) */
export function useInstalledApps(): WindowKind[] {
  const s = useSyncExternalStore((f) => { listeners.add(f); window.addEventListener("storage", f); return () => { listeners.delete(f); window.removeEventListener("storage", f); }; }, () => installedApps().join(), () => "");
  return s.split(",").filter(isKind);
}

const isIos = () => typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);

const isMacSafari = () => typeof navigator !== "undefined" && /Macintosh/.test(navigator.userAgent) && /Version\/[\d.]+.*Safari\//.test(navigator.userAgent) && !(navigator.maxTouchPoints > 1);
const isDesktopChromium = () => typeof navigator !== "undefined" && /Chrom(e|ium)\//.test(navigator.userAgent) && !/Android|Mobile/i.test(navigator.userAgent);

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: InstallEvent | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e as InstallEvent; emit(); });
  window.addEventListener("appinstalled", () => { deferred = null; setInstalled(kindOf(window.location.pathname) ?? "home", true); emit(); });
}

/** Returns true when it changed */
function setHead(rel: string, href: string) {
  let el = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!el) { el = document.createElement("link"); el.rel = rel; document.head.appendChild(el); }
  if (el.getAttribute("href") === href) return false;
  el.href = href;
  return true;
}
function setMeta(name: string, content: string) {
  let el = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!el) { el = document.createElement("meta"); el.name = name; document.head.appendChild(el); }
  el.content = content;
}

/** Root-layout piece: remembers the app this window was opened as, and points the page at the right app to install. */
export function PwaApp() {
  const pathname = usePathname();
  const router = useRouter();
  const locked = useLockedApp();
  const [suiteTitle] = useState(() => (typeof document === "undefined" ? "" : document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]')?.content ?? ""));

  // Started from an app's own icon (its start page carries ?pwa=<app>): this window stays in that app
  useEffect(() => {
    const want = new URLSearchParams(window.location.search).get("pwa");
    if (!isKind(want)) return;
    const check = () => {
      const own = isStandalone();
      setInstalled(want, own); // opened in a plain tab after all: it isn't installed (any more)
      if (own && want !== "home") try { sessionStorage.setItem(KEY, want); } catch { /* private mode */ }
      emit();
    };
    check();
    // Installing moves this same page into the app's new window
    const mq = window.matchMedia("(display-mode: standalone)");
    const moved = () => { if (mq.matches) check(); };
    mq.addEventListener("change", moved);
    return () => mq.removeEventListener("change", moved);
  }, []);

  useEffect(() => { markTab(pathname); }, [pathname]);

  // Another app's link opens in that app's own window. Runs before the link's own handler, which then leaves it alone.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.hasAttribute("download") || (a.target && a.target !== "_self")) return;
      if (openInAppWindow(a.href)) e.preventDefault();
    };
    const onInput = (e: Event) => { if (e.isTrusted && (e.target as HTMLInputElement | null)?.type !== "search") markDirty(); };
    window.addEventListener("click", onClick, true);
    window.addEventListener("input", onInput, true);
    return () => { window.removeEventListener("click", onClick, true); window.removeEventListener("input", onInput, true); };
  }, []);

  // An installed app that's already open is handed the page to show, instead of reloading and losing your place
  useEffect(() => {
    const q = (window as unknown as { launchQueue?: { setConsumer: (f: (p: { targetURL?: string }) => void) => void } }).launchQueue;
    q?.setConsumer(({ targetURL }) => {
      if (!targetURL) return;
      const to = new URL(targetURL), here = window.location, kind = kindOf(to.pathname);
      if (to.origin !== here.origin || here.pathname === "/login" || !kind) return;
      to.searchParams.delete("pwa");
      const now = new URL(here.href); now.searchParams.delete("pwa");
      if (to.pathname + to.search === now.pathname + now.search) return;
      if (to.pathname === homeOf(kind) && !to.search && !to.hash) return; // just "open the app": stay where you were
      if (isDirty() && !window.confirm("Leave this page? Anything you haven't saved will be lost.")) return;
      router.push(to.pathname + to.search + to.hash);
    });
  }, [router]);

  // What "Install" / "Add to Home Screen" adds from this page: the app you're in, or the whole suite on shared pages
  useEffect(() => {
    const id = locked ?? appAt(pathname);
    const a = APPS.find((x) => x.id === id);
    // The browser's install offer is for the app it was made for: drop it when the page moves to another
    if (setHead("manifest", a ? `/manifest.json?app=${a.id}` : "/manifest.json")) { deferred = null; emit(); }
    if (a) {
      setHead("apple-touch-icon", `/pwa/${a.id}-180.png?v=${APP_ICON_V}`);
      setMeta("apple-mobile-web-app-title", a.short);
    } else if (suiteTitle) {
      setHead("apple-touch-icon", "/icon-192.png?v=4");
      setMeta("apple-mobile-web-app-title", suiteTitle);
    }
  }, [pathname, locked, suiteTitle]);

  return <>{locked && (pathname === "/" || pathname === "/apps") && <LockedHome app={locked} />}<InstallSheet /></>;
}

/** Home belongs to the whole suite: inside one installed app it goes to that app. If the app was taken away, the window becomes the suite. */
function LockedHome({ app }: { app: AppId }) {
  const router = useRouter();
  const { modules, loaded } = usePublicConfig();
  const { user, loading } = useCurrentUser();
  useEffect(() => {
    if (!loaded || loading || !user) return;
    const a = appsForUser(modules, user).find((x) => x.id === app);
    if (a) { router.replace(a.home); return; }
    try { sessionStorage.removeItem(KEY); } catch { /* private mode */ }
    emit();
  }, [app, modules, loaded, user, loading, router]);
  return null;
}

/** Opens "Install <app>" on the page that has the app's manifest (?install=<app> in the link) */
export const installHref = (id: AppId | "suite") => {
  if (id === "suite") return "/apps?install=suite";
  const a = APPS.find((x) => x.id === id)!;
  // ?pwa= is kept so that on iPhone, where the page you add becomes the start page, the app still knows which it is
  return `${a.home}?pwa=${a.id}&install=${a.id}`;
};

function InstallSheet() {
  const pathname = usePathname();
  const asked = useSearchParams().get("install");
  const [want, setWant] = useState<string | null>(null);
  const ready = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => !!deferred, () => false);
  const [done, setDone] = useState(false);
  const [step, setStep] = useState<"wait" | "fixing" | "stuck">("wait");
  const { modules } = usePublicConfig();
  const { user } = useCurrentUser();
  useEffect(() => {
    setWant(asked);
    setDone(false);
  }, [pathname, asked]);
  // No offer from the browser after a moment: an app installed before v2.3.0 may still own the whole site, which blocks every
  // other install. The browser re-reads an installed app when a page it owns points at that app, so point at each in turn.
  const others = ["suite", ...appsForUser(modules, user).map((x) => x.id)].filter((id) => id !== want).join();
  useEffect(() => {
    setStep("wait");
    if (!want || isStandalone() || !isDesktopChromium()) return;
    let off = false;
    const url = (id: string) => (id === "suite" ? "/manifest.json" : `/manifest.json?app=${id}`);
    const pause = (ms: number) => new Promise((f) => setTimeout(f, ms));
    const own = appAt(pathname) ?? "suite";
    (async () => {
      await pause(3000);
      if (off || deferred) return;
      setStep("fixing");
      const known = installedApps().map((k) => (k === "home" ? "suite" : k)) as string[];
      for (const id of others.split(",").sort((a, b) => Number(known.includes(b)) - Number(known.includes(a)))) {
        setHead("manifest", url(id));
        await pause(1200);
        if (off) return;
      }
      deferred = null; // an offer made meanwhile was for another app
      setHead("manifest", url(own)); emit();
      for (let i = 0; i < 16 && !off && !deferred; i++) await pause(250);
      if (!off) setStep(deferred ? "wait" : "stuck");
    })();
    return () => {
      off = true; // closed half-way: the page goes back to its own app
      if (setHead("manifest", url(appAt(window.location.pathname) ?? "suite"))) { deferred = null; emit(); }
    };
  }, [want, pathname, others]);
  if (!want) return null;
  const a = APPS.find((x) => x.id === want);
  const name = a ? a.name : "Home with all your apps";
  const close = () => {
    setWant(null);
    const u = new URL(window.location.href);
    u.searchParams.delete("install");
    window.history.replaceState(null, "", u.pathname + (u.search || ""));
  };
  async function install() {
    if (!deferred) return;
    await deferred.prompt();
    const r = await deferred.userChoice.catch(() => ({ outcome: "dismissed" }));
    deferred = null; emit();
    if (r.outcome === "accepted") setDone(true);
  }
  return (
    <div className="fixed inset-x-0 bottom-0 z-[70] p-3 md:bottom-4 md:left-auto md:right-4 md:w-96" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
      <div role="dialog" aria-label={`Install ${name}`} className="rounded-2xl border bg-background p-4 shadow-2xl">
        <div className="flex items-start gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={a ? `/pwa/${a.id}-192.png?v=${APP_ICON_V}` : "/icon-192.png?v=4"} alt="" className="size-12 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{done ? `${a ? a.short : "Home"} is installed` : `Install ${name}`}</p>
            <p className="text-xs text-muted-foreground">{done ? "Open it from your home screen or app list." : a ? `Its own icon that opens straight into ${a.short}. Same login and data.` : "One icon that opens Home, with every app you use."}</p>
          </div>
          <button type="button" onClick={close} aria-label="Close" className="grid size-8 place-items-center rounded-full hover:bg-muted"><X className="w-4 h-4" /></button>
        </div>
        {!done && (isStandalone() ? (
          <p className="mt-3 rounded-xl bg-muted/60 p-3 text-sm">You&apos;re inside an installed app. Open this page in your browser to install another one.</p>
        ) : step === "fixing" ? (
          <p role="status" className="mt-3 rounded-xl bg-muted/60 p-3 text-sm">Getting it ready, this can take up to 15 seconds…</p>
        ) : ready ? (
          <button type="button" onClick={install} className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 font-semibold text-white hover:bg-indigo-700">
            <Download className="w-4 h-4" /> Install
          </button>
        ) : isIos() ? (
          <ol className="mt-3 space-y-1.5 rounded-xl bg-muted/60 p-3 text-sm">
            <li className="flex items-center gap-2"><span className="grid size-5 place-items-center rounded-full bg-background text-xs font-bold">1</span> Tap <Share className="inline w-4 h-4" /> <b>Share</b> in Safari</li>
            <li className="flex items-center gap-2"><span className="grid size-5 place-items-center rounded-full bg-background text-xs font-bold">2</span> Choose <SquarePlus className="inline w-4 h-4" /> <b>Add to Home Screen</b></li>
          </ol>
        ) : step === "stuck" ? (
          <p className="mt-3 rounded-xl bg-muted/60 p-3 text-sm">Already installed it? Open it from your apps. If not, choose <b>Install page as app</b> in the browser menu <b>⋮</b>. If that isn&apos;t there, an app you installed earlier is blocking it: open that app, choose <b>⋮ → Uninstall</b>, install {name} here, then install the other one again. Your data isn&apos;t touched.</p>
        ) : isMacSafari() ? (
          <p className="mt-3 rounded-xl bg-muted/60 p-3 text-sm">In the menu bar at the top of the screen, choose <b>File → Add to Dock</b>, then <b>Add</b>.</p>
        ) : (
          <p className="mt-3 rounded-xl bg-muted/60 p-3 text-sm">Open the browser menu <b>⋮</b> and choose <b>Install app</b>, <b>Add to Home screen</b> or, on a computer, <b>Cast, save and share → Install page as app</b>. If it&apos;s already installed, open it from your apps.</p>
        ))}
      </div>
    </div>
  );
}
