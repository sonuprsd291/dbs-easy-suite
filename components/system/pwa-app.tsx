"use client";

/**
 * Each app can be installed on its own (like Zoho People next to Zoho CRM): its own name, icon and start page, with
 * the same login and data. The page offers the right app to install, and an app opened from its own icon stays in it.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Download, Share, SquarePlus, X } from "lucide-react";
import { APPS, appAt, type AppId } from "@/lib/apps";

const KEY = "pwa.app";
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

const isIos = () => typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: InstallEvent | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e as InstallEvent; emit(); });
  window.addEventListener("appinstalled", () => { deferred = null; emit(); });
}

function setHead(rel: string, href: string) {
  let el = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!el) { el = document.createElement("link"); el.rel = rel; document.head.appendChild(el); }
  if (el.getAttribute("href") !== href) el.href = href;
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
    if (want && APPS.some((a) => a.id === want) && isStandalone()) {
      try { sessionStorage.setItem(KEY, want); } catch { /* private mode */ }
      emit();
    }
  }, []);

  // Home and the app list belong to the whole suite: inside one app they go to its home
  useEffect(() => {
    if (!locked || (pathname !== "/" && pathname !== "/apps")) return;
    const a = APPS.find((x) => x.id === locked);
    if (a) router.replace(a.home);
  }, [locked, pathname, router]);

  // What "Install" / "Add to Home Screen" adds from this page: the app you're in, or the whole suite on shared pages
  useEffect(() => {
    const id = locked ?? appAt(pathname);
    const a = APPS.find((x) => x.id === id);
    setHead("manifest", a ? `/manifest.json?app=${a.id}` : "/manifest.json");
    if (a) {
      setHead("apple-touch-icon", `/pwa/${a.id}-180.png?v=2`);
      setMeta("apple-mobile-web-app-title", a.short);
    } else if (suiteTitle) {
      setHead("apple-touch-icon", "/icon-192.png?v=3");
      setMeta("apple-mobile-web-app-title", suiteTitle);
    }
  }, [pathname, locked, suiteTitle]);

  return <InstallSheet />;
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
  const [want, setWant] = useState<string | null>(null);
  const ready = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => !!deferred, () => false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get("install");
    setWant(v && !isStandalone() ? v : null);
    setDone(false);
  }, [pathname]);
  if (!want) return null;
  const a = APPS.find((x) => x.id === want);
  const name = a ? a.name : "the whole suite";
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
          <img src={a ? `/pwa/${a.id}-192.png?v=2` : "/icon-192.png?v=3"} alt="" className="size-12 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{done ? `${a ? a.short : "The suite"} is installed` : `Install ${name}`}</p>
            <p className="text-xs text-muted-foreground">{done ? "Open it from your home screen or app list." : a ? `Its own icon that opens straight into ${a.short}. Same login and data.` : "One app with every app you use."}</p>
          </div>
          <button type="button" onClick={close} aria-label="Close" className="grid size-8 place-items-center rounded-full hover:bg-muted"><X className="w-4 h-4" /></button>
        </div>
        {!done && (ready ? (
          <button type="button" onClick={install} className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 font-semibold text-white hover:bg-indigo-700">
            <Download className="w-4 h-4" /> Install
          </button>
        ) : isIos() ? (
          <ol className="mt-3 space-y-1.5 rounded-xl bg-muted/60 p-3 text-sm">
            <li className="flex items-center gap-2"><span className="grid size-5 place-items-center rounded-full bg-background text-xs font-bold">1</span> Tap <Share className="inline w-4 h-4" /> <b>Share</b> in Safari</li>
            <li className="flex items-center gap-2"><span className="grid size-5 place-items-center rounded-full bg-background text-xs font-bold">2</span> Choose <SquarePlus className="inline w-4 h-4" /> <b>Add to Home Screen</b></li>
          </ol>
        ) : (
          <p className="mt-3 rounded-xl bg-muted/60 p-3 text-sm">Open the browser menu <b>⋮</b> and choose <b>Install app</b> or <b>Add to Home screen</b>. If it&apos;s already installed, open it from your apps.</p>
        ))}
      </div>
    </div>
  );
}
