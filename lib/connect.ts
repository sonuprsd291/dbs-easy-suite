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
export type WaResult = { kind: "whatsapp"; wabaId: string; phoneNumberId: string; token: string; pin: string | null; displayPhone: string | null; verifiedName: string | null };

export type GoogleResult = { kind: "google"; email: string; refreshToken: string };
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

/** Which sign-ins the connect service has set up (its /health), cached for 10 minutes */
let kindsCache: { at: number; url: string; kinds: string[] } | null = null;
export async function availableKinds(): Promise<string[]> {
  const url = connectUrl();
  if (kindsCache && kindsCache.url === url && Date.now() - kindsCache.at < 10 * 60 * 1000) return kindsCache.kinds;
  try {
    const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(5000) });
    const d = (await r.json()) as { kinds?: string[]; facebook?: boolean; whatsapp?: boolean };
    // Older services only report facebook / whatsapp
    const kinds = Array.isArray(d.kinds) ? d.kinds : [d.facebook && "facebook", d.whatsapp && "whatsapp"].filter((x): x is string => !!x);
    kindsCache = { at: Date.now(), url, kinds };
  } catch {
    kindsCache = { at: Date.now() - 9 * 60 * 1000, url, kinds: kindsCache?.kinds ?? [] }; // try again in a minute
  }
  return kindsCache.kinds;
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
