/**
 * Signed session tokens (HMAC-SHA256). No DB access here, so it is safe to
 * import from proxy.ts. Route handlers additionally check the user in the DB
 * (see lib/auth.ts) so deactivated users / changed passwords revoke sessions.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";

export const SESSION_COOKIE = "crm_session";
export const SESSION_TTL_SEC = 60 * 60 * 24 * 7; // 7 days

export type Role = "admin" | "user";

export interface SessionPayload {
  uid: string;
  role: Role;
  ver: number; // user's sessionVersion at issue time
  exp: number; // unix seconds
}

let _secret: string | null = null;

/**
 * SESSION_SECRET env wins. Otherwise a random secret is generated once and
 * stored next to the database file, so each install gets its own key.
 */
export function getSessionSecret(): string {
  if (_secret) return _secret;
  const envSecret = process.env.SESSION_SECRET;
  if (envSecret && envSecret.length >= 32) return (_secret = envSecret);

  const dbPath = process.env.DB_PATH || path.join(process.cwd(), "prisma", "dev.db");
  const file = path.join(path.dirname(dbPath), ".session-secret");
  try {
    const existing = fs.readFileSync(file, "utf8").trim();
    if (existing.length >= 32) return (_secret = existing);
  } catch {
    // not created yet
  }
  const fresh = crypto.randomBytes(48).toString("base64url");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(file, fresh, { mode: 0o600, flag: "wx" });
    return (_secret = fresh);
  } catch {
    // Another process created it first — use theirs
    return (_secret = fs.readFileSync(file, "utf8").trim());
  }
}

function hmac(data: string): string {
  return crypto.createHmac("sha256", getSessionSecret()).update(data).digest("base64url");
}

export function signSession(p: Omit<SessionPayload, "exp">): string {
  const payload: SessionPayload = { ...p, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${hmac(body)}`;
}

export function verifySession(token: string | undefined | null): SessionPayload | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(hmac(body));
  if (sig.length !== expected.length || !crypto.timingSafeEqual(sig, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as SessionPayload;
    if (!p.uid || (p.role !== "admin" && p.role !== "user")) return null;
    if (typeof p.exp !== "number" || p.exp < Math.floor(Date.now() / 1000)) return null;
    return p;
  } catch {
    return null;
  }
}
