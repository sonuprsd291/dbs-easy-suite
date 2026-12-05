"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { WhatsAppIcon } from "@/components/inbox/channel-icons";
import { EmailSetupCard } from "./email-setup";

/**
 * One-click connections through the DBS connect service: Facebook & Instagram, WhatsApp, Google Ads, Outlook email,
 * team Google sign-in and LinkedIn. A button only shows when the connect service has that sign-in set up.
 */

export type ConnectKind = "facebook" | "whatsapp" | "google" | "microsoft" | "zoho" | "linkedin";
export type ConnectStatus = {
  kinds: string[];
  google: { email: string; products: string[] } | null;
  googleProducts: string[];
  microsoft: { email: string; name: string } | null;
  zoho: { email: string; name: string } | null;
  linkedin: { name: string; email: string; picture: string; expiresAt: number; expired: boolean } | null;
  pixel: { id: string } | null;
  signIn: boolean;
  social?: boolean;
  mail: { via: "microsoft" | "zoho" | "smtp" | null; smtpFrom: string };
};

// One request per page load, shared by every card and the settings page; a reload updates all of them
let statusPromise: Promise<ConnectStatus | null> | null = null;
const listeners = new Set<(s: ConnectStatus | null) => void>();
const fetchStatus = () => fetch("/api/connect", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Promise<ConnectStatus | null>;
function reloadStatus() {
  statusPromise = fetchStatus();
  void statusPromise.then((d) => listeners.forEach((l) => l(d)));
}

export function useConnectStatus(): [ConnectStatus | null, () => void] {
  const [s, setS] = useState<ConnectStatus | null>(null);
  useEffect(() => {
    let live = true;
    const on = (d: ConnectStatus | null) => { if (live) setS(d); };
    listeners.add(on);
    (statusPromise ??= fetchStatus()).then(on);
    return () => { live = false; listeners.delete(on); };
  }, []);
  return [s, reloadStatus];
}

const FbMark = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden><path fill="currentColor" d="M24 12a12 12 0 1 0-13.9 11.9v-8.4H7.1V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12z" /></svg>
);
const GoogleMark = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden>
    <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.8z" />
    <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
    <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z" />
    <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.8 3.6-4.9 6.7-4.9z" />
  </svg>
);
const MicrosoftMark = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden><path fill="#F25022" d="M1 1h10.5v10.5H1z" /><path fill="#7FBA00" d="M12.5 1H23v10.5H12.5z" /><path fill="#00A4EF" d="M1 12.5h10.5V23H1z" /><path fill="#FFB900" d="M12.5 12.5H23V23H12.5z" /></svg>
);
const ZohoMark = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden><rect width="24" height="24" rx="5" fill="#E42527" /><path fill="#fff" d="M7 7h10v2.2l-6.6 7.6H17V19H7v-2.2l6.6-7.6H7z" /></svg>
);
const LinkedInMark = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden><path fill="currentColor" d="M20.4 20.5h-3.6v-5.6c0-1.3 0-3-1.8-3s-2.1 1.4-2.1 2.9v5.7H9.4V9h3.4v1.6h.1c.5-.9 1.6-1.8 3.4-1.8 3.6 0 4.3 2.4 4.3 5.5v6.2zM5.3 7.4a2.1 2.1 0 1 1 0-4.2 2.1 2.1 0 0 1 0 4.2zM7.1 20.5H3.6V9h3.5v11.5zM22.2 0H1.8C.8 0 0 .8 0 1.7v20.6c0 .9.8 1.7 1.8 1.7h20.4c1 0 1.8-.8 1.8-1.7V1.7C24 .8 23.2 0 22.2 0z" /></svg>
);

const STYLE: Record<ConnectKind, { cls: string; icon: React.ReactNode }> = {
  facebook: { cls: "bg-[#1877F2] hover:bg-[#166fe0] text-white", icon: <FbMark /> },
  whatsapp: { cls: "bg-[#1877F2] hover:bg-[#166fe0] text-white", icon: <WhatsAppIcon className="w-5 h-5" /> },
  google: { cls: "bg-white hover:bg-gray-50 text-gray-800 border border-gray-300", icon: <GoogleMark /> },
  microsoft: { cls: "bg-white hover:bg-gray-50 text-gray-800 border border-gray-300", icon: <MicrosoftMark /> },
  zoho: { cls: "bg-white hover:bg-gray-50 text-gray-800 border border-gray-300", icon: <ZohoMark /> },
  linkedin: { cls: "bg-[#0A66C2] hover:bg-[#095aab] text-white", icon: <LinkedInMark /> },
};

/** Sends the admin to the DBS connect service to sign in */
export function ConnectButton({ kind, label }: { kind: ConnectKind; label: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function go() {
    setBusy(true); setErr("");
    const r = await fetch("/api/connect/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (r?.ok && d.url) { window.location.href = d.url; return; }
    setBusy(false); setErr(d.error || "Couldn't start. Try again.");
  }
  return (
    <div className="space-y-1.5">
      <button type="button" onClick={go} disabled={busy}
        className={`inline-flex items-center justify-center gap-2.5 h-11 px-5 rounded-lg text-sm font-semibold disabled:opacity-70 shadow-sm ${STYLE[kind].cls}`}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : STYLE[kind].icon} {label}
      </button>
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
    </div>
  );
}

const card = "rounded-xl border bg-card p-5 space-y-3";

export function Connected({ children, onDisconnect }: { children: React.ReactNode; onDisconnect?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border px-3.5 py-2.5">
      <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" aria-hidden />
      <span className="text-sm mr-auto min-w-0">{children}</span>
      {onDisconnect && <button type="button" onClick={onDisconnect} className="text-sm text-red-600 hover:underline">Disconnect</button>}
    </div>
  );
}

export async function disconnect(kind: string, what: string, reload: () => void) {
  if (!confirm(`Disconnect ${what}?`)) return;
  await fetch("/api/connect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ disconnect: kind }) }).catch(() => null);
  reload();
}

/** Core settings → WhatsApp: one-click setup (Embedded Signup) above the manual fields */
export function WhatsAppConnectCard() {
  const [s] = useConnectStatus();
  if (!s?.kinds.includes("whatsapp")) return null;
  return (
    <div className={card}>
      <div>
        <h2 className="text-base font-semibold">Connect WhatsApp</h2>
        <p className="text-sm text-muted-foreground">Sign in with Facebook, pick or create your WhatsApp Business account and verify your number. Tokens, webhooks and the app are set up for you.</p>
      </div>
      <ConnectButton kind="whatsapp" label="Connect with Facebook" />
      <p className="text-xs text-muted-foreground">Already set up by hand? It keeps working; the fields below are the manual way.</p>
    </div>
  );
}

/** Core settings → Meta: pick the Pixel for the Conversions API by signing in with Facebook */
function MetaPixelCard({ s, reload }: { s: ConnectStatus; reload: () => void }) {
  if (!s.kinds.includes("facebook")) return null;
  return (
    <div className={card}>
      <div>
        <h2 className="text-base font-semibold">Connect Meta with one click</h2>
        <p className="text-sm text-muted-foreground">Sign in with Facebook and tick your Page, its Instagram account and your Pixel (dataset). Lead forms, the Social inbox and the Conversions API are set up for you.</p>
      </div>
      {s.pixel && <Connected onDisconnect={() => disconnect("pixel", "the Pixel", reload)}>Conversions API: Pixel <span className="font-mono">{s.pixel.id}</span></Connected>}
      <ConnectButton kind="facebook" label={s.pixel ? "Reconnect with Facebook" : "Continue with Facebook"} />
      <p className="text-xs text-muted-foreground">Set up by hand already? It keeps working; the fields below are the manual way.</p>
    </div>
  );
}

const GOOGLE_LABELS: Record<string, { name: string; what: string }> = {
  conversions: { name: "Google Ads conversions", what: "Sends Qualified and Won leads to Google Ads" },
  ads: { name: "Google Ads", what: "Campaigns, spend and results" },
  analytics: { name: "Google Analytics", what: "Website visits and where they come from" },
  searchconsole: { name: "Search Console", what: "Searches, clicks and positions; submit sitemaps" },
  indexing: { name: "URL indexing", what: "Ask Google to index new pages (job and livestream pages)" },
  merchant: { name: "Merchant Center", what: "Products and shopping feed" },
  business: { name: "Business Profile", what: "Google reviews, profile and posts" },
};

/** Settings → Google: one sign-in for Google Ads, Analytics, Search Console, Merchant Center and Business Profile */
function GoogleCard({ s, reload }: { s: ConnectStatus; reload: () => void }) {
  if (!s.kinds.includes("google") && !s.google) return null;
  const offered = s.googleProducts.length ? s.googleProducts : s.google?.products ?? [];
  const has = (k: string) => !!s.google?.products.includes(k);
  return (
    <div className={card}>
      <div>
        <h2 className="text-base font-semibold">Connect Google with one click</h2>
        <p className="text-sm text-muted-foreground">Sign in once with the Google account that manages your business. On Google&apos;s screen, tick the products to share. No Google Cloud project, client ID or refresh token needed.</p>
      </div>
      {s.google && <Connected onDisconnect={() => disconnect("google", "Google", reload)}>Signed in as <b>{s.google.email}</b></Connected>}
      {offered.length > 0 && <ul className="grid sm:grid-cols-2 gap-2">
        {offered.map((k) => (
          <li key={k} className="flex items-start gap-2 rounded-lg border px-3 py-2">
            <CheckCircle2 className={`w-4 h-4 mt-0.5 shrink-0 ${has(k) ? "text-green-600" : "text-muted-foreground/40"}`} aria-hidden />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{GOOGLE_LABELS[k]?.name ?? k} <span className={`text-xs font-normal ${has(k) ? "text-green-600" : "text-muted-foreground"}`}>{has(k) ? "Connected" : s.google ? "Not shared" : ""}</span></span>
              <span className="block text-xs text-muted-foreground">{GOOGLE_LABELS[k]?.what}</span>
            </span>
          </li>
        ))}
      </ul>}
      {s.kinds.includes("google") && <ConnectButton kind="google" label={s.google ? "Sign in again" : "Continue with Google"} />}
      {s.google && has("conversions") && <p className="text-xs text-muted-foreground">For conversions, fill in the Customer ID and conversion action IDs below. While connected this way, the OAuth Client ID, Client Secret and Refresh Token fields aren&apos;t used.</p>}
      {s.google && !has("conversions") && <p className="text-xs text-muted-foreground">Ads conversions weren&apos;t shared, so the manual fields below are still used for them.</p>}
    </div>
  );
}

/** Core settings → Google sign-in: let the team sign in with Google using DBS's Google app */
function GoogleSignInCard({ s, reload }: { s: ConnectStatus; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  const [on, setOn] = useState(s.signIn);
  if (!s.kinds.includes("google-login") && !s.signIn) return null;
  async function toggle(next: boolean) {
    setBusy(true); setOn(next);
    await fetch("/api/connect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ signIn: next }) }).catch(() => null);
    setBusy(false); reload();
  }
  return (
    <div className={card}>
      <div>
        <h2 className="text-base font-semibold">Google sign-in without setup</h2>
        <p className="text-sm text-muted-foreground">Adds “Continue with Google” to the login page using DBS&apos;s Google app. Only people already in your team can use it: their Google email must match their account.</p>
      </div>
      <label className="flex items-center gap-2.5 text-sm">
        <input type="checkbox" role="switch" className="switch" checked={on} disabled={busy} onChange={(e) => toggle(e.target.checked)} />
        Let the team sign in with Google
        {busy && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
      </label>
      <p className="text-xs text-muted-foreground">If you fill in your own Client ID and secret below, your own Google app is used instead.</p>
    </div>
  );
}

/** Core settings → LinkedIn */
function LinkedInCard({ s, reload }: { s: ConnectStatus; reload: () => void }) {
  const li = s.linkedin;
  return (
    <div className={card}>
      <div>
        <h2 className="text-base font-semibold">LinkedIn</h2>
        <p className="text-sm text-muted-foreground">Connect the LinkedIn account of your business. LinkedIn features in the suite use this connection.</p>
      </div>
      {li && <Connected onDisconnect={() => disconnect("linkedin", "LinkedIn", reload)}>
        Connected as <b>{li.name || li.email}</b>{li.name && li.email ? ` (${li.email})` : ""}
        {li.expired ? <span className="block text-xs text-red-600">The sign-in has expired. Connect again.</span>
          : li.expiresAt ? <span className="block text-xs text-muted-foreground">LinkedIn asks you to sign in again by {new Date(li.expiresAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}.</span> : null}
      </Connected>}
      {s.kinds.includes("linkedin") && <ConnectButton kind="linkedin" label={li ? "Connect again" : "Continue with LinkedIn"} />}
    </div>
  );
}

/** The one-click card for a Core settings tab (nothing when the connect service doesn't offer it) */
export function ConnectCards({ tab, sub = "" }: { tab: string; sub?: string }) {
  const [s, reload] = useConnectStatus();
  if (!s) return null;
  if (tab === "meta" && (!sub || sub === "ads")) return <MetaPixelCard s={s} reload={reload} />;
  if (tab === "google") return <GoogleCard s={s} reload={reload} />;
  if (tab === "notifications" && (!sub || sub === "email")) return <EmailSetupCard s={s} reload={reload} />;
  if (tab === "signin") return <GoogleSignInCard s={s} reload={reload} />;
  if (tab === "linkedin") return <LinkedInCard s={s} reload={reload} />;
  return null;
}

/** The LinkedIn tab shows once the connect service offers LinkedIn, or while an account is connected */
export const linkedInTabOn = (s: ConnectStatus | null) => !!s && (s.kinds.includes("linkedin") || !!s.linkedin);
