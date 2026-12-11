/**
 * One-click connections through the DBS connect service (services/connect): Facebook & Instagram, WhatsApp, Google Ads,
 * Outlook / Microsoft 365 or Zoho Mail email and LinkedIn, all using apps owned by DBS. Team "Sign in with Google" uses it too
 * (lib/google-login.ts).
 *
 * 1. start(): a secret nonce is kept here; only its hash goes in the browser link to the connect service.
 * 2. The admin signs in there; the service redirects back to /settings/connect?kind=…&handoff=…
 * 3. collect(): server to server, the install proves it started (the nonce) and receives the result once.
 * 4. Facebook / WhatsApp only, register(): the install tells the service which Page / Instagram / WhatsApp account ids are
 *    its own, plus a callback URL and a secret, so Meta's webhooks are forwarded here (app/api/meta/relay), signed.
 * 5. accessToken(): Google, Microsoft and LinkedIn access tokens are refreshed through the service, which holds the
 *    client secrets; the install keeps only the refresh token.
 */
import crypto from "crypto";
import db from "@/lib/db";

export const DEFAULT_CONNECT_URL = "https://connect.marketingwithdbs.com";
export const connectUrl = () => (db.settings.get("meta.connectUrl") || process.env.META_CONNECT_URL || DEFAULT_CONNECT_URL).replace(/\/+$/, "");

export const KINDS = ["facebook", "whatsapp", "google", "microsoft", "zoho", "linkedin"] as const;
export type Kind = (typeof KINDS)[number];
export const isKind = (k: unknown): k is Kind => typeof k === "string" && (KINDS as readonly string[]).includes(k);
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("base64url");

/** The browser link to the connect service. nonce: kept by the caller (settings for admin connects, a cookie for team sign-in). */
export function startUrl(kind: Kind | "google-login", origin: string, nonce: string): string {
  const u = new URL(`${connectUrl()}/start`);
  u.search = new URLSearchParams({ kind, install: origin, nh: sha(nonce) }).toString();
  return u.toString();
}

export function start(kind: Kind, origin: string): string {
  const nonce = crypto.randomBytes(24).toString("base64url");
  db.settings.set(`connect.pending.${kind}`, JSON.stringify({ nonce, at: Date.now() }));
  return startUrl(kind, origin, nonce);
}

function nonceFor(kind: Kind): string | null {
  try {
    const v = JSON.parse(db.settings.get(`connect.pending.${kind}`) || "null") as { nonce: string; at: number } | null;
    return v && Date.now() - v.at < 15 * 60 * 1000 ? v.nonce : null;
  } catch { return null; }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${connectUrl()}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error || `Connect service error ${r.status}`);
  return d as T;
}

export type FbPage = { id: string; name: string; token: string; igId: string | null; igUsername: string | null };
export type FbResult = { kind: "facebook"; pages: FbPage[]; pixels?: { id: string; name: string }[]; userToken?: string };
export type WaResult = { kind: "whatsapp"; wabaId: string; phoneNumberId: string; token: string; pin: string | null; displayPhone: string | null; verifiedName: string | null; expiresIn?: number | null };

/** Google products one "Continue with Google" can cover (keys as the connect service sends them) */
export const GOOGLE_PRODUCTS = {
  conversions: "Google Ads conversions",
  ads: "Google Ads reports",
  analytics: "Google Analytics",
  searchconsole: "Search Console",
  indexing: "URL indexing",
  merchant: "Merchant Center",
  business: "Business Profile",
} as const;
export type GoogleProduct = keyof typeof GOOGLE_PRODUCTS;
export type GoogleResult = { kind: "google"; email: string; refreshToken: string; products?: GoogleProduct[] };
export type MicrosoftResult = { kind: "microsoft"; email: string; name: string; refreshToken: string };
export type ZohoResult = { kind: "zoho"; email: string; name: string; accountId: string; accountsServer: string; mailApi: string; refreshToken: string };
export type LinkedInResult = { kind: "linkedin"; id: string; name: string; email: string; picture: string; accessToken: string; expiresAt: number; refreshToken: string | null };
export type Result = FbResult | WaResult | GoogleResult | MicrosoftResult | ZohoResult | LinkedInResult;

// The result can be collected only once, so keep it while the admin picks a Page (10 minutes)
const results = new Map<string, { at: number; r: Result }>();

export async function collect(kind: Kind, handoff: string): Promise<Result> {
  const kept = results.get(handoff);
  if (kept && Date.now() - kept.at < 10 * 60 * 1000) return kept.r;
  const nonce = nonceFor(kind);
  if (!nonce) throw new Error("This connection expired. Start again.");
  const r = await post<Result>("/exchange", { handoff, nonce });
  if (r.kind !== kind) throw new Error("Unexpected result from the connect service");
  results.set(handoff, { at: Date.now(), r });
  return r;
}

/** For sign-ins that don't register webhooks: forget the nonce and the kept result */
export function done(kind: Kind, handoff: string) {
  results.delete(handoff);
  db.settings.set(`connect.pending.${kind}`, "");
}

/** Team sign-in: swap the handoff for the verified email, with the nonce kept in the browser's signed cookie */
export async function collectLogin(handoff: string, nonce: string): Promise<string | null> {
  const r = await post<{ kind?: string; email?: string }>("/exchange", { handoff, nonce }).catch(() => null);
  return r?.kind === "google-login" && typeof r.email === "string" ? r.email.toLowerCase() : null;
}

/** Which sign-ins the connect service has set up, and which Google products it asks for (its /health), cached 10 minutes */
type Available = { kinds: string[]; googleProducts: string[] };
let availCache: { at: number; url: string; v: Available } | null = null;
/** One-click sign-ins are hidden unless this install turns them on (EASY_CONNECT=on in .env). Connections made earlier keep working. */
export const easyConnectOn = () => process.env.EASY_CONNECT === "on";
export async function availableConnect(): Promise<Available> {
  if (!easyConnectOn()) return { kinds: [], googleProducts: [] };
  const url = connectUrl();
  if (availCache && availCache.url === url && Date.now() - availCache.at < 10 * 60 * 1000) return availCache.v;
  try {
    const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(5000) });
    const d = (await r.json()) as { kinds?: string[]; facebook?: boolean; whatsapp?: boolean; googleProducts?: string[] };
    // Older services only report facebook / whatsapp, and only ask Google for Ads conversions
    const kinds = Array.isArray(d.kinds) ? d.kinds : [d.facebook && "facebook", d.whatsapp && "whatsapp"].filter((x): x is string => !!x);
    const googleProducts = Array.isArray(d.googleProducts) ? d.googleProducts : kinds.includes("google") ? ["conversions"] : [];
    availCache = { at: Date.now(), url, v: { kinds, googleProducts } };
  } catch {
    availCache = { at: Date.now() - 9 * 60 * 1000, url, v: availCache?.v ?? { kinds: [], googleProducts: [] } }; // try again in a minute
  }
  return availCache.v;
}

/**
 * The Google connection made with "Continue with Google", if any. Its refresh token is kept apart from the manual
 * Google Ads fields (google.refreshToken) so connecting never overwrites a manual setup. Connections made before the
 * products list existed kept the token in google.refreshToken and covered Ads conversions only.
 */
export function googleConnection(): { refreshToken: string; email: string; products: string[] } | null {
  const get = (k: string) => db.settings.get(k) || "";
  if (get("google.via") !== "connect") return null;
  const refreshToken = get("connect.googleRefreshToken") || get("google.refreshToken");
  if (!refreshToken) return null;
  return { refreshToken, email: get("google.connectEmail"), products: (get("google.connectProducts") || "conversions").split(",").filter(Boolean) };
}

/**
 * A fresh access token for a refresh token issued to a DBS app, cached until shortly before it expires.
 * Microsoft rotates refresh tokens: onRotate saves the new one.
 */
const tokens = new Map<string, { token: string; until: number }>();
export async function accessToken(provider: "google" | "microsoft" | "zoho" | "linkedin", refreshToken: string, onRotate?: (rt: string) => void, extra?: { accountsServer?: string }): Promise<string> {
  const key = `${provider}:${sha(refreshToken)}`;
  const c = tokens.get(key);
  if (c && c.until > Date.now()) return c.token;
  const r = await post<{ accessToken: string; expiresIn: number; refreshToken: string | null }>("/token", { provider, refreshToken, ...extra });
  if (!r.accessToken) throw new Error("The connect service didn't return a token");
  tokens.set(key, { token: r.accessToken, until: Date.now() + Math.max(60, (r.expiresIn || 3600) - 300) * 1000 });
  if (r.refreshToken && r.refreshToken !== refreshToken) onRotate?.(r.refreshToken);
  return r.accessToken;
}

/** Ask the connect service to forward Meta's events for these accounts to this install */
export async function register(kind: "facebook" | "whatsapp", handoff: string, ids: string[], origin: string) {
  const nonce = nonceFor(kind);
  if (!nonce) throw new Error("This connection expired. Start again.");
  let secret = db.settings.get("meta.relaySecret");
  if (!secret) { secret = crypto.randomBytes(32).toString("base64url"); db.settings.set("meta.relaySecret", secret); }
  await post("/register", { handoff, nonce, ids, callback: `${origin}/api/meta/relay`, secret });
  results.delete(handoff);
  db.settings.set(`connect.pending.${kind}`, "");
}

/** A relayed event is genuine when it's signed with our secret and recent */
export function verifyRelay(raw: string, ts: string | null, sig: string | null): boolean {
  const secret = db.settings.get("meta.relaySecret");
  if (!secret || !ts || !sig || !/^\d+$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > 600) return false;
  const want = Buffer.from("sha256=" + crypto.createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex"));
  const got = Buffer.from(sig);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

/**
 * WhatsApp connected through the service: its business token lasts 60 days, so renew it every 30 days (and once after an
 * update, for numbers connected before renewal existed). Tokens entered by hand (a permanent System User token) are left alone.
 */
const WA_RENEW_MS = 30 * 24 * 3_600_000;
export async function renewWhatsAppToken(): Promise<"renewed" | "skipped"> {
  const get = (k: string) => db.settings.get(k) || "";
  const token = get("wa.accessToken");
  if (get("wa.via") !== "connect" || !token) return "skipped";
  const at = Number(get("wa.tokenRenewedAt")) || 0;
  if (Date.now() - at < WA_RENEW_MS) return "skipped";
  const r = await post<{ token: string; expiresIn: number | null }>("/meta/refresh", { token });
  if (!r.token) throw new Error("The connect service didn't return a token");
  db.settings.setMany({ "wa.accessToken": r.token, "wa.tokenRenewedAt": String(Date.now()) });
  return "renewed";
}
