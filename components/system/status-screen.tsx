"use client";

/**
 * Full-page status screens: page not found, something went wrong, offline.
 * One layout so every failure looks like part of the app, with a clear next step.
 */
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowLeft, Copy, Check, Home, Loader2, RotateCw } from "lucide-react";

export type StatusKind = "notfound" | "error" | "offline";

const BRAND = process.env.NEXT_PUBLIC_BRAND_NAME || "DBS Easy Business Suite";

export function StatusScreen({
  kind, title, text, code, onRetry, retrying, children,
}: {
  kind: StatusKind;
  title: string;
  text: string;
  /** A reference the team can quote to support (error digest) */
  code?: string;
  onRetry?: () => void;
  retrying?: boolean;
  children?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const canBack = useSyncExternalStore(noop, () => window.history.length > 1, () => false);

  const copy = async () => {
    if (!code) return;
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* not allowed */ }
  };

  return (
    <main className="status-screen flex-1 min-h-dvh flex items-center justify-center px-4 py-10 bg-background text-foreground">
      <div className="w-full max-w-md text-center">
        <Illustration kind={kind} />
        <p className="mt-6 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          {kind === "notfound" ? "Error 404" : kind === "offline" ? "No connection" : "Something broke"}
        </p>
        <h1 className="mt-2 text-2xl sm:text-[28px] font-bold tracking-tight text-balance">{title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground text-balance">{text}</p>

        {children}

        <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
          {onRetry && (
            <button type="button" onClick={onRetry} disabled={retrying}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium shadow-sm disabled:opacity-70 transition-colors">
              {retrying ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCw className="w-4 h-4" />}
              {retrying ? "Trying again…" : "Try again"}
            </button>
          )}
          {canBack && (
            <button type="button" onClick={() => window.history.back()}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-lg border bg-card hover:bg-muted text-sm font-medium transition-colors">
              <ArrowLeft className="w-4 h-4" /> Go back
            </button>
          )}
          <Link href="/"
            className={`inline-flex items-center gap-2 h-10 px-4 rounded-lg text-sm font-medium transition-colors ${onRetry ? "hover:bg-muted text-muted-foreground hover:text-foreground" : "bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm"}`}>
            <Home className="w-4 h-4" /> Home
          </Link>
        </div>

        {code && (
          <button type="button" onClick={copy} title="Copy reference"
            className="mt-6 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-foreground hover:bg-muted font-mono">
            Ref {code} {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
          </button>
        )}
        <p className="mt-10 text-xs text-muted-foreground/70">{BRAND}</p>
      </div>
    </main>
  );
}

/** Small line drawings in the accent colour; no images to load, so they work offline too */
function Illustration({ kind }: { kind: StatusKind }) {
  return (
    <div className="relative mx-auto w-28 h-28">
      <div className="absolute inset-0 rounded-[2rem] bg-indigo-50 dark:bg-indigo-500/10 rotate-6" />
      <div className="absolute inset-0 rounded-[2rem] border border-indigo-100 dark:border-indigo-400/20 bg-card shadow-sm flex items-center justify-center text-indigo-600 dark:text-indigo-400">
        <svg viewBox="0 0 64 64" width="56" height="56" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          {kind === "offline" && (<>
            <path d="M10 26a32 32 0 0 1 44 0" opacity=".35" />
            <path d="M18 34a20 20 0 0 1 28 0" opacity=".6" />
            <path d="M26 42a9 9 0 0 1 12 0" />
            <circle cx="32" cy="50" r="2.5" fill="currentColor" stroke="none" />
            <path d="M12 12l40 40" className="text-rose-500" stroke="currentColor" />
          </>)}
          {kind === "notfound" && (<>
            <circle cx="28" cy="28" r="15" />
            <path d="M39 39l13 13" />
            <path d="M23 24.5a5 5 0 1 1 6.5 4.8c-1 .3-1.5 1.1-1.5 2.1V33" />
            <circle cx="28" cy="38" r="1.6" fill="currentColor" stroke="none" />
          </>)}
          {kind === "error" && (<>
            <path d="M20 14v10M30 14v10" />
            <path d="M14 24h22v8a11 11 0 0 1-22 0z" />
            <path d="M25 43v7" />
            <path d="M42 30l6-6M46 38h8M42 46l6 6" className="text-amber-500" stroke="currentColor" />
          </>)}
        </svg>
      </div>
    </div>
  );
}

const noop = () => () => {};
const subscribeOnline = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); };
};
/** Is the device online? (true while rendering on the server) */
export const useOnline = () => useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);

/** Calls onBack when the connection returns; used by the offline screen */
export function useReconnect(onBack: () => void) {
  const online = useOnline();
  useEffect(() => {
    window.addEventListener("online", onBack);
    return () => window.removeEventListener("online", onBack);
  }, [onBack]);
  return online;
}
