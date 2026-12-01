"use client";

/**
 * Full-page status screens: page not found, something went wrong, offline.
 * One layout so every failure looks like part of the app, with a clear next step.
 */
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowLeft, Copy, Check, Home, Loader2, RotateCw } from "lucide-react";

export type StatusKind = "notfound" | "error" | "offline";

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
    <main className="status-screen flex-1 min-h-dvh flex items-center justify-center px-4 py-12 bg-background text-foreground">
      <div className="w-full max-w-sm text-center">
        <Illustration kind={kind} />
        <h1 className="mt-8 text-2xl sm:text-[28px] font-bold tracking-tight text-balance">{title}</h1>
        <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground text-balance">{text}</p>

        {children}

        <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
          {canBack && !onRetry && (
            <button type="button" onClick={() => window.history.back()}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-full border bg-card hover:bg-muted text-sm font-medium transition-colors">
              <ArrowLeft className="w-4 h-4" /> Go back
            </button>
          )}
          {onRetry && (
            <button type="button" onClick={onRetry} disabled={retrying}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium shadow-sm disabled:opacity-70 transition-colors">
              {retrying ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCw className="w-4 h-4" />}
              {retrying ? "Trying…" : "Try again"}
            </button>
          )}
          <Link href="/"
            className={`inline-flex items-center gap-2 h-10 px-5 rounded-full text-sm font-medium transition-colors ${onRetry ? "text-muted-foreground hover:text-foreground hover:bg-muted" : "bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm"}`}>
            <Home className="w-4 h-4" /> Home
          </Link>
        </div>

        {code && (
          <button type="button" onClick={copy} title="Copy reference for support"
            className="mt-8 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] text-muted-foreground/70 hover:text-foreground hover:bg-muted font-mono">
            ref {code} {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
          </button>
        )}
      </div>
    </main>
  );
}

/** Hand-drawn style line art in the accent colour, gently animated; inline so it works offline too */
function Illustration({ kind }: { kind: StatusKind }) {
  if (kind === "notfound") {
    // "4 0 4" where the 0 is a magnifying glass, still searching
    return (
      <div className="flex items-center justify-center gap-1 select-none text-indigo-600 dark:text-indigo-400" aria-hidden>
        <span className="font-heading text-[88px] leading-none font-extrabold tracking-tighter">4</span>
        <svg viewBox="0 0 80 80" width="84" height="84" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round" className="st-search">
          <circle cx="34" cy="34" r="22" />
          <path d="M51 51l17 17" />
          <path d="M24 28a12 12 0 0 1 10-8" strokeWidth="4" opacity=".45" />
        </svg>
        <span className="font-heading text-[88px] leading-none font-extrabold tracking-tighter">4</span>
      </div>
    );
  }
  // A plug and its socket: apart and reaching for each other when offline, sparking when something broke
  const off = kind === "offline";
  return (
    <svg viewBox="0 0 200 90" width="220" height="99" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"
      className="mx-auto text-indigo-600 dark:text-indigo-400" aria-hidden>
      <path d="M4 45h36" opacity=".35" />
      <g className={off ? "st-plug" : ""}>
        <path d="M40 30h22a8 8 0 0 1 8 8v14a8 8 0 0 1-8 8H40z" />
        <path d="M70 38h12M70 52h12" />
      </g>
      <g className={off ? "st-socket" : ""}>
        <path d="M138 30h-22a8 8 0 0 0-8 8v14a8 8 0 0 0 8 8h22z" />
        <path d="M116 40v0M116 50v0" strokeWidth="5" />
      </g>
      <path d="M138 45h58" opacity=".35" />
      {off ? (
        <g className="st-gap text-rose-500" stroke="currentColor" strokeWidth="3">
          <path d="M95 26v8M95 56v8" />
        </g>
      ) : (
        <g className="st-spark text-amber-500" stroke="currentColor" strokeWidth="3">
          <path d="M96 18l-6 10h9l-6 10" />
          <path d="M84 70l-6 6M106 70l6 6" />
        </g>
      )}
    </svg>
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
