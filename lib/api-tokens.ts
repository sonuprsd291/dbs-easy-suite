/**
 * Access for AI assistants and scripts (the MCP server at /api/mcp).
 *
 * Two kinds of token, both acting as one person with exactly their permissions:
 *  - personal tokens ("pat"): made on My account, sent as `Authorization: Bearer dbs_pat_…`
 *  - OAuth tokens ("oauth"): issued to an app the person approved (e.g. Claude's connector), short-lived with a refresh token
 * Only a SHA-256 of each token is stored.
 */
import crypto from "crypto";
import db, { getDb, type User } from "@/lib/db";

export type TokenRow = {
  id: string; userId: string; name: string; kind: "pat" | "oauth"; clientId: string | null; prefix: string;
  tokenHash: string; refreshHash: string | null; expiresAt: string | null; refreshExpiresAt: string | null;
  createdAt: string; lastUsedAt: string | null; revokedAt: string | null;
  /** "read" = look only; "write" = may also create and change records */
  scope: Scope;
};
export type Scope = "read" | "write";
const cleanScope = (s: unknown): Scope => (s === "write" ? "write" : "read");
export type OAuthClient = { id: string; name: string; redirectUris: string; createdAt: string };

let ready = false;
function d() {
  const x = getDb();
  if (!ready) {
    x.exec(`
      CREATE TABLE IF NOT EXISTS ApiToken (
        id TEXT PRIMARY KEY, userId TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, clientId TEXT, prefix TEXT NOT NULL,
        tokenHash TEXT NOT NULL UNIQUE, refreshHash TEXT UNIQUE, expiresAt TEXT, refreshExpiresAt TEXT,
        createdAt TEXT NOT NULL, lastUsedAt TEXT, revokedAt TEXT
      );
      CREATE INDEX IF NOT EXISTS ApiToken_user ON ApiToken(userId);
      CREATE TABLE IF NOT EXISTS OAuthClient (id TEXT PRIMARY KEY, name TEXT NOT NULL, redirectUris TEXT NOT NULL, createdAt TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS OAuthCode (
        codeHash TEXT PRIMARY KEY, clientId TEXT NOT NULL, userId TEXT NOT NULL, redirectUri TEXT NOT NULL,
        challenge TEXT NOT NULL, expiresAt TEXT NOT NULL
      );
    `);
    const cols = (t: string) => (x.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
    if (!cols("ApiToken").includes("scope")) x.exec("ALTER TABLE ApiToken ADD COLUMN scope TEXT NOT NULL DEFAULT 'read'");
    if (!cols("OAuthCode").includes("scope")) x.exec("ALTER TABLE OAuthCode ADD COLUMN scope TEXT NOT NULL DEFAULT 'read'");
    ready = true;
  }
  return x;
}

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const rand = (n = 32) => crypto.randomBytes(n).toString("base64url");
const id = () => crypto.randomBytes(12).toString("hex");
const now = () => new Date().toISOString();
const later = (sec: number) => new Date(Date.now() + sec * 1000).toISOString();

export const ACCESS_TTL = 60 * 60; // OAuth access token: 1 hour
const REFRESH_TTL = 60 * 60 * 24 * 60; // refresh token: 60 days (renewed on each use)
const CODE_TTL = 5 * 60;

// ── Personal tokens ─────────────────────────────────────────────────────────

export function createPersonalToken(userId: string, name: string, scope: Scope = "read"): { token: string; row: TokenRow } {
  const token = `dbs_pat_${rand()}`;
  const row: TokenRow = { id: id(), userId, name: name.trim().slice(0, 60) || "Personal token", kind: "pat", clientId: null, prefix: token.slice(0, 12),
    tokenHash: sha(token), refreshHash: null, expiresAt: null, refreshExpiresAt: null, createdAt: now(), lastUsedAt: null, revokedAt: null, scope: cleanScope(scope) };
  d().prepare(`INSERT INTO ApiToken (id, userId, name, kind, clientId, prefix, tokenHash, refreshHash, expiresAt, refreshExpiresAt, createdAt, lastUsedAt, revokedAt, scope)
    VALUES (@id, @userId, @name, @kind, @clientId, @prefix, @tokenHash, @refreshHash, @expiresAt, @refreshExpiresAt, @createdAt, @lastUsedAt, @revokedAt, @scope)`).run(row);
  return { token, row };
}

/** What My account lists: personal tokens and connected apps that are still live */
export function tokensFor(userId: string) {
  const rows = d().prepare("SELECT * FROM ApiToken WHERE userId = ? AND revokedAt IS NULL ORDER BY createdAt DESC").all(userId) as TokenRow[];
  const t = now();
  return rows.filter((r) => r.kind === "pat" || (r.refreshExpiresAt ?? "") > t)
    .map((r) => ({ id: r.id, name: r.name, kind: r.kind, scope: cleanScope(r.scope), prefix: r.kind === "pat" ? r.prefix : null, createdAt: r.createdAt, lastUsedAt: r.lastUsedAt }));
}

export function revokeToken(userId: string, tokenId: string): boolean {
  return d().prepare("UPDATE ApiToken SET revokedAt = ? WHERE id = ? AND userId = ? AND revokedAt IS NULL").run(now(), tokenId, userId).changes > 0;
}

/** Everything for one person (e.g. when they're deactivated) */
/** Change what a token or connected app may do */
export function setScope(userId: string, tokenId: string, scope: Scope): boolean {
  return d().prepare("UPDATE ApiToken SET scope = ? WHERE id = ? AND userId = ? AND revokedAt IS NULL").run(cleanScope(scope), tokenId, userId).changes > 0;
}

/** Workspace switch (admin): may AI assistants make changes at all? On unless switched off. */
export const aiWritesAllowed = () => db.settings.get("ai.writes") !== "0";

export function revokeAllFor(userId: string) {
  d().prepare("UPDATE ApiToken SET revokedAt = ? WHERE userId = ? AND revokedAt IS NULL").run(now(), userId);
}

/** Bearer token → the active person it acts for (null when unknown, expired, revoked or the person is inactive) */
export function userForToken(token: string | null | undefined): { user: User; tokenId: string; scope: Scope } | null {
  if (!token || token.length > 200 || !/^dbs_(pat|at)_/.test(token)) return null;
  const r = d().prepare("SELECT * FROM ApiToken WHERE tokenHash = ?").get(sha(token)) as TokenRow | undefined;
  if (!r || r.revokedAt || (r.expiresAt && r.expiresAt < now())) return null;
  const u = db.user.findById(r.userId);
  if (!u || !u.active) return null;
  // Last used, at most once a minute
  if (!r.lastUsedAt || Date.parse(r.lastUsedAt) < Date.now() - 60_000) d().prepare("UPDATE ApiToken SET lastUsedAt = ? WHERE id = ?").run(now(), r.id);
  return { user: u, tokenId: r.id, scope: cleanScope(r.scope) };
}

// ── OAuth 2.1 (authorization code + PKCE, dynamic client registration) ─────

export function registerClient(name: string, redirectUris: string[]): OAuthClient {
  const c: OAuthClient = { id: `dbs_client_${rand(16)}`, name: name.trim().slice(0, 80) || "AI assistant", redirectUris: JSON.stringify(redirectUris), createdAt: now() };
  d().prepare("INSERT INTO OAuthClient (id, name, redirectUris, createdAt) VALUES (@id, @name, @redirectUris, @createdAt)").run(c);
  return c;
}

export function getClient(clientId: string): (OAuthClient & { uris: string[] }) | null {
  const c = d().prepare("SELECT * FROM OAuthClient WHERE id = ?").get(clientId) as OAuthClient | undefined;
  if (!c) return null;
  let uris: string[] = [];
  try { uris = JSON.parse(c.redirectUris); } catch { /* bad row */ }
  return { ...c, uris };
}

/** A redirect URI is acceptable when it's https, or http on this machine (desktop apps) */
export function okRedirect(u: string): boolean {
  try {
    const x = new URL(u);
    if (x.hash) return false;
    return x.protocol === "https:" || (x.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(x.hostname));
  } catch { return false; }
}

export function createCode(clientId: string, userId: string, redirectUri: string, challenge: string, scope: Scope = "read"): string {
  const code = rand();
  d().prepare("DELETE FROM OAuthCode WHERE expiresAt < ?").run(now());
  d().prepare("INSERT INTO OAuthCode (codeHash, clientId, userId, redirectUri, challenge, expiresAt, scope) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(sha(code), clientId, userId, redirectUri, challenge, later(CODE_TTL), cleanScope(scope));
  return code;
}

type Issued = { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; scope: string };

function issue(userId: string, clientId: string, name: string, scope: Scope): Issued {
  const access = `dbs_at_${rand()}`, refresh = `dbs_rt_${rand()}`;
  d().prepare(`INSERT INTO ApiToken (id, userId, name, kind, clientId, prefix, tokenHash, refreshHash, expiresAt, refreshExpiresAt, createdAt, lastUsedAt, revokedAt, scope)
    VALUES (?, ?, ?, 'oauth', ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`)
    .run(id(), userId, name, clientId, access.slice(0, 12), sha(access), sha(refresh), later(ACCESS_TTL), later(REFRESH_TTL), now(), scope);
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL, refresh_token: refresh, scope: scope === "write" ? "mcp:read mcp:write" : "mcp:read" };
}

/** Code → tokens. One use only; PKCE (S256) must match. */
export function exchangeCode(code: string, clientId: string, redirectUri: string, verifier: string): Issued | { error: string } {
  const row = d().prepare("SELECT * FROM OAuthCode WHERE codeHash = ?").get(sha(code)) as { clientId: string; userId: string; redirectUri: string; challenge: string; expiresAt: string; scope: string } | undefined;
  d().prepare("DELETE FROM OAuthCode WHERE codeHash = ?").run(sha(code));
  if (!row || row.expiresAt < now() || row.clientId !== clientId || (redirectUri && row.redirectUri !== redirectUri)) return { error: "invalid_grant" };
  if (!verifier || crypto.createHash("sha256").update(verifier).digest("base64url") !== row.challenge) return { error: "invalid_grant" };
  const u = db.user.findById(row.userId);
  if (!u || !u.active) return { error: "invalid_grant" };
  return issue(row.userId, clientId, getClient(clientId)?.name ?? "AI assistant", cleanScope(row.scope));
}

/** Refresh: the old pair is retired and a new pair issued (rotation) */
export function refreshTokens(refresh: string, clientId: string): Issued | { error: string } {
  const r = d().prepare("SELECT * FROM ApiToken WHERE refreshHash = ?").get(sha(refresh)) as TokenRow | undefined;
  if (!r || r.revokedAt || r.clientId !== clientId || (r.refreshExpiresAt ?? "") < now()) return { error: "invalid_grant" };
  const u = db.user.findById(r.userId);
  if (!u || !u.active) return { error: "invalid_grant" };
  d().prepare("UPDATE ApiToken SET revokedAt = ? WHERE id = ?").run(now(), r.id);
  return issue(r.userId, clientId, r.name, cleanScope(r.scope));
}
