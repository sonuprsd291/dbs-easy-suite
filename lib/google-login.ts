/**
 * "Sign in with Google" (OpenID Connect, authorization-code flow). Optional: shown on the login page only
 * once Core settings → Google sign-in has a Client ID and secret. Only people already on the team can
 * sign in this way (matched by their Google email); it never creates accounts.
 */
import crypto from "crypto";
import { NextRequest } from "next/server";
import { getSetting } from "@/lib/config";
import { getSessionSecret } from "@/lib/session";

export const STATE_COOKIE = "g_login";
export const PENDING_COOKIE = "g_pending";

export function googleLoginConfig() {
  return {
    clientId: getSetting("login.googleClientId", "GOOGLE_LOGIN_CLIENT_ID"),
    clientSecret: getSetting("login.googleClientSecret", "GOOGLE_LOGIN_CLIENT_SECRET"),
  };
}
const ownClient = () => { const c = googleLoginConfig(); return !!(c.clientId && c.clientSecret); };
/** "own": this install's own Google client. "connect": DBS's Google app through the connect service (no setup). */
export const googleLoginMode = (): "own" | "connect" | null => ownClient() ? "own" : getSetting("login.googleVia", "GOOGLE_LOGIN_VIA") === "connect" ? "connect" : null;
export const googleLoginOn = () => googleLoginMode() !== null;

/** This workspace's public address (APP_URL, or what the browser used) */
export function publicOrigin(req: NextRequest): string {
  const env = (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
  if (env) return env;
  const host = req.headers.get("x-forwarded-host")?.split(",")[0].trim() || req.headers.get("host");
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0].trim() || req.nextUrl.protocol.replace(":", "");
  return host ? `${proto}://${host}` : req.nextUrl.origin;
}
export const redirectUri = (req: NextRequest) => `${publicOrigin(req)}/api/auth/google/callback`;

// Small signed values for the two short-lived cookies
const mac = (s: string) => crypto.createHmac("sha256", getSessionSecret()).update(`glogin:${s}`).digest("base64url");
export function sign(data: object, ttlSec: number): string {
  const body = Buffer.from(JSON.stringify({ ...data, exp: Math.floor(Date.now() / 1000) + ttlSec })).toString("base64url");
  return `${body}.${mac(body)}`;
}
export function unsign<T>(v: string | undefined): T | null {
  if (!v || v.length > 2048) return null;
  const dot = v.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = v.slice(0, dot), a = Buffer.from(v.slice(dot + 1)), b = Buffer.from(mac(body));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString());
    return typeof p.exp === "number" && p.exp > Date.now() / 1000 ? (p as T) : null;
  } catch { return null; }
}

export function authUrl(req: NextRequest, state: string, nonce: string): string {
  const q = new URLSearchParams({
    client_id: googleLoginConfig().clientId, redirect_uri: redirectUri(req), response_type: "code",
    scope: "openid email profile", state, nonce, prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/**
 * Swap the code for the ID token, straight from Google's token endpoint over TLS (so its claims can be
 * trusted without fetching Google's keys), and check it is for this app, unexpired, and a verified email.
 */
export async function emailFromCode(req: NextRequest, code: string, nonce: string): Promise<string | null> {
  const c = googleLoginConfig();
  // GOOGLE_TOKEN_URL: only for automated tests against a local stand-in
  const r = await fetch(process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: c.clientId, client_secret: c.clientSecret, redirect_uri: redirectUri(req), grant_type: "authorization_code" }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!r?.ok) { console.warn("[google login] token exchange failed", r?.status, await r?.text().catch(() => "")); return null; }
  const { id_token } = (await r.json().catch(() => ({}))) as { id_token?: string };
  const part = id_token?.split(".")[1];
  if (!part) return null;
  try {
    const t = JSON.parse(Buffer.from(part, "base64url").toString());
    const issOk = t.iss === "https://accounts.google.com" || t.iss === "accounts.google.com";
    if (!issOk || t.aud !== c.clientId || !(t.exp > Date.now() / 1000) || t.nonce !== nonce) return null;
    if (t.email_verified !== true || typeof t.email !== "string") return null;
    return t.email.toLowerCase();
  } catch { return null; }
}
