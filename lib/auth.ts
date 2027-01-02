/**
 * Server-side auth: password hashing, session cookies, and route guards.
 *
 * Usage in a route handler:
 *   const auth = requireUser(req);        // or requireAdmin(req)
 *   if ("error" in auth) return auth.error;
 *   auth.user // PublicUser
 */
import { apiApp, userHasApp } from "@/lib/apps";
import { rememberAppUrl } from "@/lib/app-url";
import { enabledModules } from "@/lib/licence";
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import db, { getDb, type PublicUser, type User, toPublicUser } from "@/lib/db";
import { SESSION_COOKIE, SESSION_TTL_SEC, signSession, verifySession } from "@/lib/session";

// ── Passwords (scrypt) ───────────────────────────────────────────────────────

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
export const MIN_PASSWORD_LENGTH = 8;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  if (!password || password.length > 200 || typeof stored !== "string" || stored.length > 512) return false;
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, block, parallel, saltB64, hashB64] = parts;
  const N = Number(n), r = Number(block), p = Number(parallel);
  if (!Number.isInteger(N) || N < 2 || N > 32768 || !Number.isInteger(r) || r < 1 || r > 8
    || !Number.isInteger(p) || p < 1 || p > 4 || N * r * p > 262144) return false;
  const salt = Buffer.from(saltB64, "base64");
  const expected = Buffer.from(hashB64, "base64");
  if (salt.length < 16 || salt.length > 64 || expected.length < 32 || expected.length > 128) return false;
  try {
    const actual = crypto.scryptSync(password, salt, expected.length, { N, r, p });
    return crypto.timingSafeEqual(actual, expected);
  } catch { return false; }
}

// Used when the email doesn't exist, so response time doesn't reveal it
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString("hex"));
export function burnPasswordCheck(password: string) {
  verifyPassword(password, DUMMY_HASH);
}

export function validatePassword(pw: unknown): string | null {
  if (typeof pw !== "string" || pw.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  }
  if (pw.length > 200) return "Password is too long";
  return null;
}

export function validateEmail(email: unknown): string | null {
  if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return "Enter a valid email address";
  }
  return null;
}

// ── Sessions ─────────────────────────────────────────────────────────────────

function isSecure(req: NextRequest): boolean {
  const proto = req.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  return req.nextUrl.protocol === "https:";
}

export function setSessionCookie(res: NextResponse, req: NextRequest, u: User) {
  res.cookies.set(SESSION_COOKIE, signSession({ uid: u.id, role: u.role, ver: u.sessionVersion }), {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecure(req),
    path: "/",
    maxAge: SESSION_TTL_SEC,
  });
}

export function clearSessionCookie(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
}

/** Full check: valid signature, user still exists, active, and session not revoked. */
export function getSessionUser(req: NextRequest): User | null {
  const p = verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!p) return null;
  const u = db.user.findById(p.uid);
  if (!u || !u.active || u.sessionVersion !== p.ver || u.role !== p.role) return null;
  return u;
}

type Guard = { user: PublicUser; raw: User } | { error: NextResponse };

export function requireUser(req: NextRequest): Guard {
  const u = getSessionUser(req);
  if (!u) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const user = toPublicUser(u);
  // Per-person app access: a user without an app can't use its API, whatever page they came from
  const path = req.nextUrl.pathname;
  const app = apiApp(path);
  const allowedApps = path === "/api/whatsapp/templates" || path === "/api/whatsapp/templates/media"
    ? ["crm", "invoice", "whatsapp"]
    : app ? [app] : [];
  if (allowedApps.length) {
    const permitted = allowedApps.filter(module => userHasApp(user, module));
    if (!permitted.length) return { error: NextResponse.json({ error: "You don't have access to this app. Ask an admin." }, { status: 403 }) };
    if (!enabledModules().some(module => permitted.includes(module))) return { error: NextResponse.json({ error: "This app is unavailable on this workspace" }, { status: 404 }) };
  }
  rememberAppUrl(req);
  return { user, raw: u };
}

export function requireAdmin(req: NextRequest): Guard {
  const g = requireUser(req);
  if ("error" in g) return g;
  if (g.user.role !== "admin") return { error: NextResponse.json({ error: "Admins only" }, { status: 403 }) };
  return g;
}

/** The one person who owns this install; other admins are refused. */
export function requireOwner(req: NextRequest): Guard {
  const g = requireAdmin(req);
  if ("error" in g) return g;
  if (!g.raw.isOwner) return { error: NextResponse.json({ error: "Only the Owner can do this" }, { status: 403 }) };
  return g;
}

// ── First-run admin from env (for scripted installs) ─────────────────────────

export function ensureBootstrapAdmin() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || db.user.count() > 0) return;
  if (validateEmail(email) || validatePassword(password)) {
    console.warn("[auth] ADMIN_EMAIL / ADMIN_PASSWORD invalid — skipping bootstrap admin");
    return;
  }
  createFirstAdmin(process.env.ADMIN_NAME || "Admin", email, password);
}

export function createFirstAdmin(name: string, email: string, password: string): User | null {
  return getDb().transaction(() => {
    if (db.user.count() > 0) return null;
    return db.user.create({ name, email, passwordHash: hashPassword(password), role: "admin" });
  }).immediate();
}

// ── Login rate limiting (in-memory, per IP + email) ──────────────────────────

const attempts = new Map<string, { count: number; first: number }>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_RATE_LIMIT_KEYS = 20_000;
let sweepAfter = 0;

function sweepRateLimits(now: number) {
  if (now < sweepAfter) return;
  for (const [key, entry] of attempts) if (now - entry.first >= WINDOW_MS) attempts.delete(key);
  sweepAfter = now + 60_000;
}

/**
 * The caller's IP. X-Forwarded-For can be forged by the client, but the reverse proxy
 * appends the real address at the END, so we count from the right: TRUSTED_PROXY_HOPS
 * proxies in front of the app (default 1, e.g. Traefik; use 2 for Cloudflare + Traefik).
 */
export function clientIp(req: NextRequest): string {
  const hops = Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS) || 1);
  const chain = (req.headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (chain.length) return chain[Math.max(0, chain.length - hops)];
  return req.headers.get("x-real-ip") || "local";
}

export function isRateLimited(key: string, max = MAX_ATTEMPTS): boolean {
  const now = Date.now();
  sweepRateLimits(now);
  const a = attempts.get(key);
  if (!a) return attempts.size >= MAX_RATE_LIMIT_KEYS;
  if (now - a.first >= WINDOW_MS) {
    attempts.delete(key);
    return false;
  }
  return a.count >= max;
}

export function recordFailure(key: string) {
  const now = Date.now();
  sweepRateLimits(now);
  const a = attempts.get(key);
  if (a && now - a.first < WINDOW_MS) a.count++;
  else if (a || attempts.size < MAX_RATE_LIMIT_KEYS) attempts.set(key, { count: 1, first: now });
}

export function clearFailures(key: string) {
  attempts.delete(key);
}
