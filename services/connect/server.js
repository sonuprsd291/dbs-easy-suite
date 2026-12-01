/**
 * DBS connect service: one app per provider, owned by DBS, for every self-hosted DBS Easy Business Suite install.
 * Customers sign in with a button; they never create an app, a client ID, a token or a webhook.
 *
 *  - facebook:     Facebook Login for Business → Pages (+ linked Instagram), Page tokens, Pixels for the Conversions API
 *  - whatsapp:     WhatsApp Embedded Signup → WhatsApp Business Account, phone number, business token
 *  - google:       Google Ads (conversions, reports), Analytics, Search Console, URL indexing, Merchant Center, Business Profile
 *                  → one refresh token and the list of products the person allowed
 *  - google-login: "Sign in with Google" for the install's team → a verified email address
 *  - microsoft:    Outlook / Microsoft 365 email (Mail.Send) → refresh token
 *  - zoho:         Zoho Mail (any data centre) → refresh token, mail account id and from address
 *  - linkedin:     Sign In with LinkedIn (OpenID) → access token and profile
 *  - Meta webhooks are received here and forwarded to the install that owns that Page / Instagram / WhatsApp account,
 *    signed with that install's own secret.
 *  - /token refreshes Google / Microsoft / Zoho / LinkedIn access tokens for installs (the client secrets stay here).
 *
 * Tokens are handed to the install once (server to server) and not kept here. Only Meta webhook routing
 * (asset id → install URL + secret) is stored, in DATA_DIR/routes.json. Meta events wait in DATA_DIR/queue until
 * their install has them (see "Delivery queue").
 *
 * No dependencies: node server.js (Node 18+). See README.md for the provider app setup and environment variables.
 */
"use strict";
const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const env = (k, d = "") => (process.env[k] ?? d).trim();
const PORT = Number(env("PORT", "3300"));
const PUBLIC_URL = env("PUBLIC_URL", `http://127.0.0.1:${PORT}`).replace(/\/+$/, "");
const APP_ID = env("META_APP_ID");
const APP_SECRET = env("META_APP_SECRET");
const VERIFY_TOKEN = env("META_VERIFY_TOKEN");
const FB_CONFIG_ID = env("FB_CONFIG_ID");
const WA_CONFIG_ID = env("WA_CONFIG_ID");
const VERSION = env("GRAPH_VERSION", "v21.0");
const GRAPH = `${env("GRAPH_BASE", "https://graph.facebook.com")}/${VERSION}`;
const DIALOG = env("DIALOG_BASE", "https://www.facebook.com");
const DATA_DIR = env("DATA_DIR", path.join(__dirname, "data"));
// Only these install hosts may connect (comma list; "*.example.com" allowed).
const ALLOWED = env("ALLOWED_INSTALLS").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
// Development only: ALLOW_ANY_INSTALL=1 lets any https host (and http://localhost) start a sign-in. In production the
// installs must be listed, otherwise a link could send a person's Facebook, Google or WhatsApp tokens to a stranger's server.
const ANY_INSTALL = env("ALLOW_ANY_INSTALL") === "1";
if (!ALLOWED.length && !ANY_INSTALL) console.warn("[connect] ALLOWED_INSTALLS is empty: no install can connect. List the install hosts, or set ALLOW_ANY_INSTALL=1 for local development only.");

// OAuth providers. Each one is optional: a provider without its client id and secret is reported as off in /health,
// and installs hide its button. *_AUTH_URL / *_TOKEN_URL / *_API overrides exist only for tests against a stand-in.
const OAUTH = {
  google: {
    id: env("GOOGLE_CLIENT_ID"), secret: env("GOOGLE_CLIENT_SECRET"),
    auth: env("GOOGLE_AUTH_URL", "https://accounts.google.com/o/oauth2/v2/auth"), token: env("GOOGLE_TOKEN_URL", "https://oauth2.googleapis.com/token"),
  },
  microsoft: {
    id: env("MS_CLIENT_ID"), secret: env("MS_CLIENT_SECRET"),
    auth: env("MS_AUTH_URL", "https://login.microsoftonline.com/common/oauth2/v2.0/authorize"), token: env("MS_TOKEN_URL", "https://login.microsoftonline.com/common/oauth2/v2.0/token"),
  },
  // Zoho accounts live in several data centres: the sign-in starts at .com and Zoho sends the person's own
  // accounts server back (accounts-server); tokens are swapped and refreshed there.
  zoho: {
    id: env("ZOHO_CLIENT_ID"), secret: env("ZOHO_CLIENT_SECRET"),
    auth: env("ZOHO_AUTH_URL", "https://accounts.zoho.com/oauth/v2/auth"), token: env("ZOHO_TOKEN_URL", "https://accounts.zoho.com/oauth/v2/token"),
  },
  linkedin: {
    id: env("LINKEDIN_CLIENT_ID"), secret: env("LINKEDIN_CLIENT_SECRET"),
    auth: env("LINKEDIN_AUTH_URL", "https://www.linkedin.com/oauth/v2/authorization"), token: env("LINKEDIN_TOKEN_URL", "https://www.linkedin.com/oauth/v2/accessToken"),
  },
};
const MS_GRAPH = env("MS_GRAPH_API", "https://graph.microsoft.com/v1.0");
const LINKEDIN_API = env("LINKEDIN_API", "https://api.linkedin.com/v2");
// A Zoho accounts server we may send the client secret to. ZOHO_ACCOUNTS_TEST: one extra server, for tests only.
const zohoServer = (s) => {
  const v = String(s || "").replace(/\/+$/, "");
  return /^https:\/\/accounts\.(zoho\.(com|eu|in|com\.au|jp|com\.cn|sa|uk)|zohocloud\.ca)$/.test(v) || (!!env("ZOHO_ACCOUNTS_TEST") && v === env("ZOHO_ACCOUNTS_TEST")) ? v : null;
};
const zohoMailApi = (server) => env("ZOHO_MAIL_API") || server.replace("://accounts.", "://mail.");
// Google products behind one "Continue with Google". GOOGLE_PRODUCTS (comma list of the keys) limits what is asked
// for, e.g. while Google hasn't approved Business Profile API access yet. Empty = all.
const GOOGLE_SCOPES = {
  conversions: "https://www.googleapis.com/auth/datamanager",
  ads: "https://www.googleapis.com/auth/adwords",
  analytics: "https://www.googleapis.com/auth/analytics.readonly",
  // Full Search Console: also submit sitemaps and manage sites, not only read
  searchconsole: "https://www.googleapis.com/auth/webmasters",
  // Ask Google to (re)index a URL. Google allows the Indexing API for job posting and livestream pages only
  indexing: "https://www.googleapis.com/auth/indexing",
  merchant: "https://www.googleapis.com/auth/content",
  business: "https://www.googleapis.com/auth/business.manage",
};
const GOOGLE_ON = (() => {
  const want = env("GOOGLE_PRODUCTS").split(",").map((x) => x.trim()).filter((x) => GOOGLE_SCOPES[x]);
  return want.length ? want : Object.keys(GOOGLE_SCOPES);
})();
// What each sign-in asks for, and which provider app it uses
const KINDS = {
  google: { provider: "google", scope: `openid email ${GOOGLE_ON.map((k) => GOOGLE_SCOPES[k]).join(" ")}`, extra: { access_type: "offline", prompt: "consent", include_granted_scopes: "false" } },
  "google-login": { provider: "google", scope: "openid email", extra: { prompt: "select_account" } },
  microsoft: { provider: "microsoft", scope: "openid email profile offline_access https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.Send", extra: { prompt: "select_account" } },
  zoho: { provider: "zoho", scope: "ZohoMail.accounts.READ,ZohoMail.messages.CREATE", extra: { access_type: "offline", prompt: "consent" } },
  linkedin: { provider: "linkedin", scope: "openid profile email w_member_social", extra: {} },
};
const oauthOn = (provider) => !!(OAUTH[provider]?.id && OAUTH[provider]?.secret);
const metaOn = () => !!(APP_ID && APP_SECRET);
const kindOn = (kind) => kind === "facebook" ? metaOn() && !!FB_CONFIG_ID : kind === "whatsapp" ? metaOn() && !!WA_CONFIG_ID : !!KINDS[kind] && oauthOn(KINDS[kind].provider);

// ── Storage ────────────────────────────────────────────────────────────────
fs.mkdirSync(DATA_DIR, { recursive: true });
const ROUTES_FILE = path.join(DATA_DIR, "routes.json");
let routes = {};
try { routes = JSON.parse(fs.readFileSync(ROUTES_FILE, "utf8")); } catch { routes = {}; }
const saveRoutes = () => { const tmp = ROUTES_FILE + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(routes, null, 1), { mode: 0o600 }); fs.renameSync(tmp, ROUTES_FILE); };

// Short-lived, in memory: sign-ins in progress and results waiting for their install (10 minutes)
const pending = new Map(); // state → { install, nh, kind, at }
const handoffs = new Map(); // handoff → { install, nh, kind, result, ids, at }
const TTL = 10 * 60 * 1000;
setInterval(() => { const t = Date.now(); for (const m of [pending, handoffs]) for (const [k, v] of m) if (t - v.at > TTL) m.delete(k); }, 60_000).unref();

const rand = (n = 24) => crypto.randomBytes(n).toString("base64url");
const sha = (s) => crypto.createHash("sha256").update(s).digest("base64url");
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

const isIpLiteral = (h) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.startsWith("[");
function okInstall(u) {
  try {
    if (typeof u !== "string" || u.length > 300) return false;
    const x = new URL(u);
    const h = x.hostname.toLowerCase();
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(h);
    if (x.pathname !== "/" && x.pathname !== "") return false;
    if (x.username || x.password || x.search || x.hash) return false;
    if (ALLOWED.length) {
      // Listed installs only, exactly as listed (https unless the list names a local dev address)
      if (x.protocol !== "https:" && !(x.protocol === "http:" && local)) return false;
      return ALLOWED.some((p) => (p.startsWith("*.") ? h.endsWith(p.slice(1)) : h === p));
    }
    if (!ANY_INSTALL) return false;
    if (x.protocol === "http:") return local;
    // Any public https host; never loopback or bare IP addresses, so the service can't be pointed at itself or its network
    return x.protocol === "https:" && !local && !isIpLiteral(h);
  } catch { return false; }
}
// Sign-ins in progress are kept in memory: cap them so a flood of /start requests can't exhaust it
const MAX_PENDING = 5000;

// ── Graph API ─────────────────────────────────────────────────────────────
async function graph(p, { token, method = "GET", body, query } = {}) {
  const u = new URL(`${GRAPH}/${p}`);
  for (const [k, v] of Object.entries(query ?? {})) u.searchParams.set(k, v);
  const res = await fetch(u, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data?.error?.error_user_msg || data?.error?.message || `Meta error ${res.status}`); e.code = data?.error?.code; throw e; }
  return data;
}

// ── HTTP helpers ──────────────────────────────────────────────────────────
function send(res, status, body, headers = {}) {
  const isStr = typeof body === "string";
  res.writeHead(status, { "Content-Type": isStr ? "text/html; charset=utf-8" : "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", ...headers });
  res.end(isStr ? body : JSON.stringify(body));
}
const redirect = (res, to) => { res.writeHead(302, { Location: to, "Cache-Control": "no-store" }); res.end(); };
async function readBody(req, limit = 2_000_000) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw new Error("too large"); chunks.push(c); }
  return Buffer.concat(chunks).toString("utf8");
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// Where the browser goes back to on the install: team sign-in has its own landing route, everything else finishes in settings
const back = (install, kind, params) => kind === "google-login"
  ? `${install}/api/auth/google/connect?${new URLSearchParams(params)}`
  : `${install}/settings/connect?${new URLSearchParams({ kind, ...params })}`;

async function form(url, params) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams(params), signal: AbortSignal.timeout(20000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) { const e = new Error(data.error_description || data.error?.message || (typeof data.error === "string" ? data.error : "") || `Sign-in error ${res.status}`); e.code = typeof data.error === "string" ? data.error : res.status; throw e; }
  return data;
}
async function getJson(url, token) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || data?.message || `Error ${res.status}`);
  return data;
}
// Claims of an ID token that came straight from the provider's token endpoint over TLS (so no signature check is needed)
function idClaims(idToken) {
  try { return JSON.parse(Buffer.from(String(idToken).split(".")[1], "base64url").toString()); } catch { return null; }
}

// Per-address limits a minute: /token 120, /start 30. The reverse proxy appends the real address at the END of
// X-Forwarded-For (earlier entries can be forged by the client), so count from the right.
const hits = new Map();
setInterval(() => hits.clear(), 60_000).unref();
const clientIp = (req) => { const chain = String(req.headers["x-forwarded-for"] || "").split(",").map((s) => s.trim()).filter(Boolean); return chain.length ? chain[chain.length - 1] : String(req.socket.remoteAddress || ""); };
const limited = (req, max = 120, bucket = "") => { if (hits.size > 50_000) hits.clear(); const key = `${bucket}|${clientIp(req)}`; const n = (hits.get(key) || 0) + 1; hits.set(key, n); return n > max; };

function page(title, inner) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark;--bg:#f6f7fb;--card:#fff;--fg:#0f172a;--mut:#64748b;--b:#e2e8f0}@media(prefers-color-scheme:dark){:root{--bg:#0b1220;--card:#111a2e;--fg:#e2e8f0;--mut:#94a3b8;--b:#1f2a44}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:16px}
.c{background:var(--card);border:1px solid var(--b);border-radius:16px;padding:28px;max-width:420px;width:100%;box-shadow:0 10px 30px -12px rgba(16,24,40,.2)}h1{font-size:20px;margin:0 0 6px}p{color:var(--mut);margin:0 0 18px}
button{width:100%;height:44px;border:0;border-radius:10px;background:#1877f2;color:#fff;font-weight:600;font-size:15px;cursor:pointer}button:disabled{opacity:.6}.e{color:#dc2626;margin-top:12px;font-size:14px}</style></head><body><div class="c">${inner}</div></body></html>`;
}

// ── Routes ────────────────────────────────────────────────────────────────
async function handle(req, res) {
  const u = new URL(req.url, PUBLIC_URL);
  const p = u.pathname;

  if (p === "/health") {
    const kinds = ["facebook", "whatsapp", ...Object.keys(KINDS)].filter(kindOn);
    return send(res, 200, { ok: true, configured: metaOn(), facebook: kindOn("facebook"), whatsapp: kindOn("whatsapp"), kinds, googleProducts: kindOn("google") ? GOOGLE_ON : [], installs: new Set(Object.values(routes).map((r) => r.install)).size, waiting: waiting(), unreachable: Object.values(installs).filter((x) => x.down).length, alerts: mailOn() && !!ALERT_EMAIL }, { "Access-Control-Allow-Origin": "*" });
  }

  // 1. The install sends the admin here: /start?kind=facebook|whatsapp&install=https://crm.example.com&nh=<sha256 of a secret only the install knows>
  if (p === "/start" && req.method === "GET") {
    const kind = u.searchParams.get("kind"), install = (u.searchParams.get("install") || "").replace(/\/+$/, ""), nh = u.searchParams.get("nh") || "";
    if (!["facebook", "whatsapp", ...Object.keys(KINDS)].includes(kind) || !okInstall(install) || !/^[A-Za-z0-9_-]{20,100}$/.test(nh)) return send(res, 400, page("Can't connect", `<h1>Can't connect</h1><p>This link isn't valid. Start again from your DBS settings.</p>`));
    if (limited(req, 30, "start") || pending.size >= MAX_PENDING || handoffs.size >= MAX_PENDING) return send(res, 429, page("Busy", `<h1>Please try again in a minute</h1><p>The connect service is busy right now.</p>`));
    if (KINDS[kind]) {
      if (!kindOn(kind)) return redirect(res, back(install, kind, { error: "This sign-in isn't set up on the connect service yet" }));
      const k = KINDS[kind], o = OAUTH[k.provider];
      const state = rand(), nonce = rand(16);
      pending.set(state, { install, nh, kind, nonce, at: Date.now() });
      const d = new URL(o.auth);
      d.search = new URLSearchParams({ client_id: o.id, redirect_uri: `${PUBLIC_URL}/cb/${k.provider}`, response_type: "code", scope: k.scope, state, ...(["linkedin", "zoho"].includes(k.provider) ? {} : { nonce }), ...k.extra }).toString();
      return redirect(res, d.toString());
    }
    if (!metaOn()) return send(res, 503, page("Not set up", `<h1>Not set up yet</h1><p>The connect service is missing its Meta app details.</p>`));
    const state = rand();
    pending.set(state, { install, nh, kind, at: Date.now() });
    if (kind === "facebook") {
      if (!FB_CONFIG_ID) return redirect(res, back(install, kind, { error: "Facebook sign-in isn't set up on the connect service yet" }));
      const d = new URL(`${DIALOG}/${VERSION}/dialog/oauth`);
      d.search = new URLSearchParams({ client_id: APP_ID, redirect_uri: `${PUBLIC_URL}/cb`, state, config_id: FB_CONFIG_ID, response_type: "code", override_default_response_type: "true" }).toString();
      return redirect(res, d.toString());
    }
    if (!WA_CONFIG_ID) return redirect(res, back(install, kind, { error: "WhatsApp sign-up isn't set up on the connect service yet" }));
    return send(res, 200, waPage(state), { "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline' https://connect.facebook.net; frame-src https://*.facebook.com; connect-src 'self' https://*.facebook.com; img-src * data:; style-src 'unsafe-inline'" });
  }

  // 2a. Facebook Login for Business comes back here
  if (p === "/cb" && req.method === "GET") {
    const st = pending.get(u.searchParams.get("state") || "");
    if (!st) return send(res, 400, page("Expired", `<h1>That took too long</h1><p>Start again from your DBS settings.</p>`));
    pending.delete(u.searchParams.get("state"));
    if (u.searchParams.get("error")) return redirect(res, back(st.install, "facebook", { error: u.searchParams.get("error_description") || "Facebook sign-in was cancelled" }));
    try {
      const t = await graph("oauth/access_token", { query: { client_id: APP_ID, client_secret: APP_SECRET, redirect_uri: `${PUBLIC_URL}/cb`, code: u.searchParams.get("code") || "" } });
      let token = t.access_token;
      // A long-lived user token gives Page tokens that don't expire
      try { const l = await graph("oauth/access_token", { query: { grant_type: "fb_exchange_token", client_id: APP_ID, client_secret: APP_SECRET, fb_exchange_token: token } }); if (l.access_token) token = l.access_token; } catch { /* system-user tokens are already long-lived */ }
      const acc = await graph("me/accounts", { token, query: { fields: "id,name,access_token,instagram_business_account{id,username}", limit: "100" } });
      const pages = (acc.data || []).filter((x) => x.access_token).map((x) => ({ id: x.id, name: x.name, token: x.access_token, igId: x.instagram_business_account?.id || null, igUsername: x.instagram_business_account?.username || null }));
      // Pixels (datasets) the person shared, for the Conversions API. Optional: needs the Pixel asset in the configuration.
      const pixels = await findPixels(token);
      if (!pages.length && !pixels.size) return redirect(res, back(st.install, "facebook", { error: "No Facebook Pages were shared. Sign in again and tick your Page (and its Instagram account)." }));
      const h = rand();
      handoffs.set(h, { ...st, at: Date.now(), result: { kind: "facebook", pages, pixels: [...pixels.values()], userToken: token }, ids: pages.flatMap((x) => [x.id, x.igId].filter(Boolean)) });
      return redirect(res, back(st.install, "facebook", { handoff: h }));
    } catch (e) {
      return redirect(res, back(st.install, "facebook", { error: `Facebook: ${e.message}` }));
    }
  }

  // 2c. Google / Microsoft / LinkedIn come back here
  const cbm = /^\/cb\/(google|microsoft|zoho|linkedin)$/.exec(p);
  if (cbm && req.method === "GET") {
    const provider = cbm[1], o = OAUTH[provider];
    const st = pending.get(u.searchParams.get("state") || "");
    if (!st || KINDS[st.kind]?.provider !== provider) return send(res, 400, page("Expired", `<h1>That took too long</h1><p>Start again from your DBS settings.</p>`));
    pending.delete(u.searchParams.get("state"));
    if (u.searchParams.get("error")) return redirect(res, back(st.install, st.kind, { error: u.searchParams.get("error") === "access_denied" ? "Sign-in was cancelled" : (u.searchParams.get("error_description") || "Sign-in didn't finish").slice(0, 200) }));
    try {
      let tokenUrl = o.token, zs = null;
      if (provider === "zoho") {
        zs = zohoServer(u.searchParams.get("accounts-server") || "https://accounts.zoho.com");
        if (!zs) throw new Error("Unknown Zoho region");
        tokenUrl = env("ZOHO_TOKEN_URL") || `${zs}/oauth/v2/token`;
      }
      const t = await form(tokenUrl, { client_id: o.id, client_secret: o.secret, code: u.searchParams.get("code") || "", redirect_uri: `${PUBLIC_URL}/cb/${provider}`, grant_type: "authorization_code" });
      const c = t.id_token ? idClaims(t.id_token) : null;
      if (!["linkedin", "zoho"].includes(provider) && (!c || c.aud !== o.id || c.nonce !== st.nonce || !(c.exp > Date.now() / 1000))) throw new Error("the sign-in couldn't be checked");
      let result;
      if (st.kind === "google-login" || st.kind === "google") {
        if (!/^(https:\/\/)?accounts\.google\.com$/.test(String(c.iss)) || c.email_verified !== true || typeof c.email !== "string") throw new Error("Google didn't confirm the email address");
        if (st.kind === "google-login") result = { kind: "google-login", email: c.email.toLowerCase() };
        else {
          if (!t.refresh_token) throw new Error("Google didn't give offline access. Remove DBS from your Google account's third-party access and try again");
          // Google lets the person untick products on its screen: keep the list of what they allowed
          const granted = new Set(String(t.scope || "").split(/\s+/));
          const products = Object.keys(GOOGLE_SCOPES).filter((k) => granted.has(GOOGLE_SCOPES[k]));
          if (!products.length) throw new Error("Tick at least one Google product on Google's screen and try again");
          result = { kind: "google", email: c.email.toLowerCase(), refreshToken: t.refresh_token, products };
        }
      } else if (provider === "microsoft") {
        if (!t.refresh_token) throw new Error("Microsoft didn't give offline access");
        const me = await getJson(`${MS_GRAPH}/me?$select=displayName,mail,userPrincipalName`, t.access_token);
        result = { kind: "microsoft", email: String(me.mail || me.userPrincipalName || c.email || "").toLowerCase(), name: me.displayName || "", refreshToken: t.refresh_token };
      } else if (provider === "zoho") {
        if (!t.refresh_token) throw new Error("Zoho didn't give offline access");
        const api = zohoMailApi(zs);
        const res2 = await fetch(`${api}/api/accounts`, { headers: { Authorization: `Zoho-oauthtoken ${t.access_token}`, Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
        const d = await res2.json().catch(() => ({}));
        const acc = (d.data || []).find((a) => a.primaryEmailAddress) || (d.data || [])[0];
        if (!res2.ok || !acc) throw new Error(d?.data?.moreInfo || d?.status?.description || "This Zoho account has no mailbox");
        const from = (acc.sendMailDetails || []).find((x) => x.status !== false && x.fromAddress === acc.primaryEmailAddress)?.fromAddress || acc.primaryEmailAddress || acc.mailboxAddress;
        result = { kind: "zoho", email: String(from || "").toLowerCase(), name: acc.displayName || "", accountId: String(acc.accountId), accountsServer: zs, mailApi: api, refreshToken: t.refresh_token };
      } else {
        const me = await getJson(`${LINKEDIN_API}/userinfo`, t.access_token);
        result = { kind: "linkedin", id: me.sub || "", name: me.name || "", email: me.email || "", picture: me.picture || "", accessToken: t.access_token,
          expiresAt: Date.now() + (Number(t.expires_in) || 5184000) * 1000, refreshToken: t.refresh_token || null };
      }
      const h = rand();
      handoffs.set(h, { ...st, at: Date.now(), result, ids: [] });
      return redirect(res, back(st.install, st.kind, { handoff: h }));
    } catch (e) {
      return redirect(res, back(st.install, st.kind, { error: String(e.message || "Sign-in didn't finish").slice(0, 200) }));
    }
  }

  // 2b. WhatsApp Embedded Signup finished in the browser: { state, code, wabaId, phoneNumberId }
  if (p === "/wa/finish" && req.method === "POST") {
    let b; try { b = JSON.parse(await readBody(req, 20_000)); } catch { return send(res, 400, { error: "Bad request" }); }
    const st = pending.get(String(b.state || ""));
    if (!st || st.kind !== "whatsapp") return send(res, 400, { error: "This sign-up expired. Start again from your DBS settings." });
    pending.delete(String(b.state));
    if (!/^\d{5,30}$/.test(String(b.wabaId || "")) || !/^\d{5,30}$/.test(String(b.phoneNumberId || ""))) return send(res, 400, { error: "WhatsApp didn't return the account details. Try again.", redirect: back(st.install, "whatsapp", { error: "WhatsApp sign-up didn't finish" }) });
    try {
      const t = await graph("oauth/access_token", { query: { client_id: APP_ID, client_secret: APP_SECRET, code: String(b.code || "") } });
      const token = t.access_token;
      const expiresIn = Number(t.expires_in) || null;
      // Events for this account come to this app, and the number is registered for the Cloud API
      await graph(`${b.wabaId}/subscribed_apps`, { token, method: "POST" });
      const pin = String(crypto.randomInt(100000, 999999));
      let registered = true;
      try { await graph(`${b.phoneNumberId}/register`, { token, method: "POST", body: { messaging_product: "whatsapp", pin } }); } catch { registered = false; }
      let display = null;
      try { display = (await graph(`${b.phoneNumberId}`, { token, query: { fields: "display_phone_number,verified_name" } })); } catch { /* optional */ }
      const h = rand();
      handoffs.set(h, { ...st, at: Date.now(), result: { kind: "whatsapp", wabaId: String(b.wabaId), phoneNumberId: String(b.phoneNumberId), token, pin: registered ? pin : null, displayPhone: display?.display_phone_number || null, verifiedName: display?.verified_name || null, expiresIn }, ids: [String(b.wabaId)] });
      return send(res, 200, { redirect: back(st.install, "whatsapp", { handoff: h }) });
    } catch (e) {
      return send(res, 502, { error: e.message, redirect: back(st.install, "whatsapp", { error: `WhatsApp: ${e.message}` }) });
    }
  }

  // 3. The install collects the result, server to server, proving it started the sign-in: { handoff, nonce }
  if (p === "/exchange" && req.method === "POST") {
    let b; try { b = JSON.parse(await readBody(req, 10_000)); } catch { return send(res, 400, { error: "Bad request" }); }
    const h = handoffs.get(String(b.handoff || ""));
    if (!h || !safeEq(sha(String(b.nonce || "")), h.nh)) return send(res, 404, { error: "Not found or expired" });
    if (h.taken) return send(res, 409, { error: "Already collected" });
    h.taken = true;
    // Only Meta sign-ins register webhook routes afterwards; nothing else needs the handoff again
    if (!["facebook", "whatsapp"].includes(h.kind)) handoffs.delete(String(b.handoff));
    return send(res, 200, h.result);
  }

  // 4. The install tells us where to send events for the accounts it chose: { handoff, nonce, ids, callback, secret }
  if (p === "/register" && req.method === "POST") {
    let b; try { b = JSON.parse(await readBody(req, 10_000)); } catch { return send(res, 400, { error: "Bad request" }); }
    const h = handoffs.get(String(b.handoff || ""));
    if (!h || !safeEq(sha(String(b.nonce || "")), h.nh)) return send(res, 404, { error: "Not found or expired" });
    const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter((x) => h.ids.includes(x));
    const cb = String(b.callback || "");
    if (!ids.length || cb.length > 400 || !cb.startsWith(`${h.install}/`) || !/^[A-Za-z0-9_-]{32,128}$/.test(String(b.secret || ""))) return send(res, 400, { error: "Bad registration" });
    for (const id of ids) {
      // An account can only be routed to one install; a change of install is logged so a takeover by a co-admin is visible
      if (routes[id] && routes[id].install !== h.install) console.warn(`[connect] ${id} moved from ${routes[id].install} to ${h.install}`);
      routes[id] = { install: h.install, callback: cb, secret: String(b.secret), at: new Date().toISOString() };
    }
    saveRoutes();
    handoffs.delete(String(b.handoff));
    return send(res, 200, { ok: true, ids });
  }

  // 5. Fresh access token for an install that holds a refresh token issued to a DBS app: { provider, refreshToken }
  //    The refresh token is the credential; it is useless without the client secret, which stays here.
  //    Zoho also needs { accountsServer }, the person's data centre.
  if (p === "/token" && req.method === "POST") {
    if (limited(req)) return send(res, 429, { error: "Too many requests" });
    let b; try { b = JSON.parse(await readBody(req, 10_000)); } catch { return send(res, 400, { error: "Bad request" }); }
    const provider = String(b.provider || ""), rt = String(b.refreshToken || "");
    if (!OAUTH[provider] || !rt || rt.length > 4000) return send(res, 400, { error: "Bad request" });
    if (!oauthOn(provider)) return send(res, 503, { error: "This sign-in isn't set up on the connect service" });
    const o = OAUTH[provider];
    let tokenUrl = o.token;
    if (provider === "zoho") {
      const zs = zohoServer(b.accountsServer || "https://accounts.zoho.com");
      if (!zs) return send(res, 400, { error: "Unknown Zoho region" });
      tokenUrl = env("ZOHO_TOKEN_URL") || `${zs}/oauth/v2/token`;
    }
    try {
      const t = await form(tokenUrl, { client_id: o.id, client_secret: o.secret, refresh_token: rt, grant_type: "refresh_token", ...(provider === "microsoft" ? { scope: KINDS.microsoft.scope } : {}) });
      return send(res, 200, { accessToken: t.access_token, expiresIn: Number(t.expires_in) || 3600, refreshToken: t.refresh_token || null });
    } catch (e) {
      return send(res, e.code === "invalid_grant" ? 401 : 502, { error: e.code === "invalid_grant" ? "The sign-in has expired or was removed. Connect again." : e.message, code: e.code });
    }
  }

  // 6. A WhatsApp business token lasts 60 days: the install swaps it for a new one before then: { token }
  //    The current token is the credential; renewing needs the app secret, which stays here.
  if (p === "/meta/refresh" && req.method === "POST") {
    if (limited(req)) return send(res, 429, { error: "Too many requests" });
    let b; try { b = JSON.parse(await readBody(req, 10_000)); } catch { return send(res, 400, { error: "Bad request" }); }
    const token = String(b.token || "");
    if (!token || token.length > 4000) return send(res, 400, { error: "Bad request" });
    if (!metaOn()) return send(res, 503, { error: "Meta isn't set up on the connect service" });
    try {
      const t = await graph("oauth/access_token", { query: { grant_type: "fb_exchange_token", client_id: APP_ID, client_secret: APP_SECRET, fb_exchange_token: token, set_token_expires_in_60_days: "true" } });
      if (!t.access_token) return send(res, 502, { error: "Meta didn't return a token" });
      return send(res, 200, { token: t.access_token, expiresIn: Number(t.expires_in) || null });
    } catch (e) {
      return send(res, e.code === 190 ? 401 : 502, { error: e.code === 190 ? "The WhatsApp connection has expired or was removed. Connect again." : e.message, code: e.code });
    }
  }

  // Meta webhooks: verification, then events routed to their install
  if (p === "/webhook" && req.method === "GET") {
    if (u.searchParams.get("hub.mode") === "subscribe" && VERIFY_TOKEN && safeEq(u.searchParams.get("hub.verify_token") || "", VERIFY_TOKEN)) { res.writeHead(200, { "Content-Type": "text/plain" }); return res.end(u.searchParams.get("hub.challenge") || ""); }
    return send(res, 403, { error: "Forbidden" });
  }
  if (p === "/webhook" && req.method === "POST") {
    const raw = await readBody(req, 5_000_000).catch(() => null);
    if (raw === null) return send(res, 413, { error: "Too large" });
    const sig = req.headers["x-hub-signature-256"] || "";
    if (!APP_SECRET || !safeEq(sig, "sha256=" + crypto.createHmac("sha256", APP_SECRET).update(raw).digest("hex"))) return send(res, 401, { error: "Invalid signature" });
    let body; try { body = JSON.parse(raw); } catch { return send(res, 400, { error: "Bad JSON" }); }
    const byInstall = new Map();
    for (const e of body.entry || []) {
      const r = routes[String(e.id)];
      if (!r) { console.warn(`[connect] no install for ${body.object} ${e.id}`); continue; }
      if (!byInstall.has(r.install)) byInstall.set(r.install, []);
      byInstall.get(r.install).push(e);
    }
    // Saved to disk first; only then is Meta told it arrived (if saving fails, Meta keeps the event and retries)
    try { for (const [install, entry] of byInstall) enqueue(install, { object: body.object, entry }); }
    catch (e) { console.error("[connect] couldn't save an event:", e.message); return send(res, 500, { error: "Try again" }); }
    send(res, 200, { ok: true });
    pump().catch((e) => console.error("[connect] queue", e));
    return;
  }

  return send(res, 404, { error: "Not found" });
}

/**
 * The Pixels (datasets) a Facebook Login for Business token can use. A system-user token often lists no ad accounts
 * under "me", so this also reads the exact assets the person ticked (debug_token → granular_scopes) and asks each one
 * what it is: a Pixel is used directly, an ad account or business contributes its Pixels.
 */
async function findPixels(token) {
  const pixels = new Map();
  const add = (x) => { if (x?.id) pixels.set(String(x.id), { id: String(x.id), name: x.name || String(x.id) }); };
  const tryRead = async (what, fn) => { try { await fn(); } catch (e) { console.warn(`[connect] pixels: ${what} failed: ${e.message}`); } };
  await tryRead("me/adaccounts", async () => {
    const ad = await graph("me/adaccounts", { token, query: { fields: "adspixels{id,name}", limit: "100" } });
    for (const a of ad.data || []) for (const x of a.adspixels?.data || []) add(x);
  });
  // A system-user token's ad accounts are "assigned" to it rather than listed under adaccounts
  await tryRead("me/assigned_ad_accounts", async () => {
    const ad = await graph("me/assigned_ad_accounts", { token, query: { fields: "id,adspixels{id,name}", limit: "100" } });
    for (const a of ad.data || []) for (const x of a.adspixels?.data || []) add(x);
  });
  const ids = new Set();
  await tryRead("debug_token", async () => {
    const d = await graph("debug_token", { query: { input_token: token, access_token: `${APP_ID}|${APP_SECRET}` } });
    const scopes = d.data?.granular_scopes || [];
    console.log(`[connect] pixels: granted ${scopes.map((g) => `${g.scope}(${(g.target_ids || []).length})`).join(", ") || "no granular scopes"}`);
    for (const g of scopes) for (const t of g.target_ids || []) ids.add(String(t));
  });
  for (const id of [...ids].slice(0, 30)) {
    await tryRead(`asset ${id}`, async () => {
      const m = await graph(id, { token, query: { metadata: "1", fields: "id,name" } });
      const type = m.metadata?.type || "";
      console.log(`[connect] pixels: asset ${id} is ${type || "unknown"}`);
      if (type === "adspixel" || type === "dataset") add(m);
      else if (type === "adaccount") {
        const px = await graph(`act_${id.replace(/^act_/, "")}/adspixels`, { token, query: { fields: "id,name", limit: "50" } });
        for (const x of px.data || []) add(x);
      } else if (type === "business") {
        for (const edge of ["owned_pixels", "client_pixels", "adspixels"]) {
          const px = await graph(`${id}/${edge}`, { token, query: { fields: "id,name", limit: "50" } }).catch(() => ({}));
          for (const x of px.data || []) add(x);
        }
      }
    });
  }
  console.log(`[connect] facebook sign-in: ${pixels.size} pixel(s) found`);
  return pixels;
}

// ── Delivery queue ─────────────────────────────────────────────────────────
// Every Meta event is written to DATA_DIR/queue before Meta is told "received", then delivered to its install in
// order, retried for MAX_RETRY_HOURS (36 h, like Meta's own retries). A restart picks up where it left off.
// When an install can't be reached for ALERT_AFTER_MIN minutes, ALERT_EMAIL and the install's admins are emailed
// (again every 6 h while it lasts); when it is back, the install gets a notice for its admins (bell + email).
// Events that still can't be delivered are moved to DATA_DIR/failed and reported the same way.
const QUEUE_DIR = path.join(DATA_DIR, "queue");
const FAILED_DIR = path.join(DATA_DIR, "failed");
const INSTALLS_FILE = path.join(DATA_DIR, "installs.json");
fs.mkdirSync(QUEUE_DIR, { recursive: true, mode: 0o700 });
fs.mkdirSync(FAILED_DIR, { recursive: true, mode: 0o700 });
const MAX_AGE = Number(env("MAX_RETRY_HOURS", "36")) * 3600_000;
const ALERT_AFTER = Number(env("ALERT_AFTER_MIN", "10")) * 60_000;
const REMIND_EVERY = 6 * 3600_000;
const BACKOFF = [10, 30, 60, 120, 300, 600, 900, 1800].map((x) => x * 1000); // then every 30 minutes
const ALERT_EMAIL = env("ALERT_EMAIL");

// install → { alerts: [admin emails the install reported], down: { since, alertedAt, lastError } | null, dropped, lost, dropMailAt }
let installs = {};
try { installs = JSON.parse(fs.readFileSync(INSTALLS_FILE, "utf8")); } catch { installs = {}; }
const saveInstalls = () => { const tmp = INSTALLS_FILE + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(installs, null, 1), { mode: 0o600 }); fs.renameSync(tmp, INSTALLS_FILE); };
const inst = (install) => (installs[install] ||= { alerts: [], down: null, dropped: 0 });

const queue = new Map(); // install → [item, …] oldest first
const writeItem = (it) => { const f = path.join(QUEUE_DIR, it.id + ".json"), tmp = f + ".tmp"; const fd = fs.openSync(tmp, "w", 0o600); fs.writeSync(fd, JSON.stringify(it)); fs.fsyncSync(fd); fs.closeSync(fd); fs.renameSync(tmp, f); };
const removeItem = (it) => { try { fs.unlinkSync(path.join(QUEUE_DIR, it.id + ".json")); } catch { /* gone */ } };
function enqueue(install, payload, { first = false } = {}) {
  const it = { id: `${Date.now().toString().padStart(13, "0")}-${crypto.randomBytes(4).toString("hex")}`, install, at: Date.now(), tries: 0, next: 0, payload };
  writeItem(it); // throws if the disk is full: the webhook then answers 500 and Meta retries
  const q = queue.get(install) || [];
  if (first) q.unshift(it); else q.push(it);
  queue.set(install, q);
}
for (const f of fs.readdirSync(QUEUE_DIR).filter((x) => x.endsWith(".json")).sort()) {
  try { const it = JSON.parse(fs.readFileSync(path.join(QUEUE_DIR, f), "utf8")); if (!queue.has(it.install)) queue.set(it.install, []); queue.get(it.install).push(it); }
  catch { fs.renameSync(path.join(QUEUE_DIR, f), path.join(FAILED_DIR, f)); }
}
const waiting = () => [...queue.values()].reduce((n, q) => n + q.length, 0);
if (waiting()) console.log(`[connect] ${waiting()} event(s) waiting from before the restart`);

/** The install's current callback and secret (the newest route for it), so a reconnect between tries still delivers */
function routeFor(install) {
  let best = null;
  for (const r of Object.values(routes)) if (r.install === install && (!best || (r.at || "") > (best.at || ""))) best = r;
  return best;
}

async function deliver(install, payload) {
  const r = routeFor(install);
  if (!r) return { ok: false, permanent: true, quiet: true, error: "it was disconnected" };
  const body = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = "sha256=" + crypto.createHmac("sha256", r.secret).update(`${ts}.${body}`).digest("hex");
  try {
    const res = await fetch(r.callback, { method: "POST", headers: { "Content-Type": "application/json", "x-dbs-relay-timestamp": ts, "x-dbs-relay-signature": sig }, body, signal: AbortSignal.timeout(20000) });
    if (res.ok) {
      // The install answers with its admins' addresses, so alerts reach them when it is down
      const j = await res.json().catch(() => null);
      const alerts = Array.isArray(j?.alerts) ? j.alerts.map(String).filter((e) => /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/.test(e)).slice(0, 10) : null;
      if (alerts && alerts.join() !== inst(install).alerts.join()) { inst(install).alerts = alerts; saveInstalls(); }
      return { ok: true };
    }
    if (res.status === 401) return { ok: false, permanent: true, error: "the install refused the signature (it was connected again elsewhere or reset)" };
    // 502/503/504 come from the install's proxy while the Suite is down or restarting; anything else is the Suite answering
    return { ok: false, down: [502, 503, 504].includes(res.status), error: `HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, down: true, error: e?.name === "TimeoutError" ? "no answer in 20 seconds" : (e?.cause?.code || e?.message || "unreachable") };
  }
}

const host = (install) => { try { return new URL(install).host; } catch { return install; } };
const when = (ms) => new Date(ms).toISOString().replace("T", " ").slice(0, 16) + " UTC";
const recipients = (install) => [...new Set([ALERT_EMAIL, ...inst(install).alerts].filter(Boolean))];

function giveUp(install, it, why, { quiet = false } = {}) {
  try { fs.renameSync(path.join(QUEUE_DIR, it.id + ".json"), path.join(FAILED_DIR, it.id + ".json")); } catch { removeItem(it); }
  console.warn(`[connect] gave up on ${it.payload.object} for ${host(install)}: ${why}`);
  if (quiet || it.payload.object === "dbs_connect_notice") return;
  const s = inst(install);
  s.dropped = (s.dropped || 0) + 1; // since the last email
  s.lost = (s.lost || 0) + 1; // since the Suite was last told
  const mailNow = Date.now() - (s.dropMailAt || 0) >= 3600_000; // at most one email an hour per install
  if (mailNow) s.dropMailAt = Date.now();
  if (!mailNow) { saveInstalls(); return; }
  const n = s.dropped; s.dropped = 0;
  // The Suite is answering (it just refused or failed this one): tell its admins in the Suite too
  if (!s.down) { try { enqueue(install, { object: "dbs_connect_notice", notice: { kind: "failed", count: n, reason: why, at: new Date(it.at).toISOString() } }); s.lost = 0; } catch { /* disk */ } }
  saveInstalls();
  mail(recipients(install), `DBS Connect: events for ${host(install)} could not be delivered`, [
    `${n} event(s) for ${install} could not be delivered. The latest was received at ${when(it.at)}.`,
    `Reason: ${why}.`,
    "New leads can be fetched again in the Suite: Settings → Meta → Lead form mapping → Fetch missed leads. Messages and comments in these events will not appear in the Suite; check them in Meta Business Suite.",
    `The events are kept on the DBS Connect server in ${FAILED_DIR}.`,
  ]);
}

function isDown(install, s, it, q, error) {
  if (!s.down) { s.down = { since: it.at, alertedAt: 0, lastError: error }; saveInstalls(); console.warn(`[connect] ${host(install)} unreachable: ${error}`); }
  s.down.lastError = error;
  const due = s.down.alertedAt ? Date.now() - s.down.alertedAt >= REMIND_EVERY : Date.now() - s.down.since >= ALERT_AFTER;
  if (!due) return;
  s.down.alertedAt = Date.now(); saveInstalls();
  mail(recipients(install), `DBS Connect: ${host(install)} is not receiving leads and messages`, [
    `${install} hasn't accepted events since ${when(s.down.since)}. Last error: ${error}.`,
    `${q.length} event(s) are saved and waiting. They are retried every 30 minutes and delivered automatically once the Suite is back, for up to ${MAX_AGE / 3600_000} hours from when each arrived.`,
    "Check that the Suite's server is running and its website opens.",
  ]);
}

function recovered(install, s, q) {
  const d = s.down; s.down = null; saveInstalls();
  console.log(`[connect] ${host(install)} is back after ${Math.round((Date.now() - d.since) / 60000)} min`);
  if (!d.alertedAt) return; // a short blip nobody was told about
  mail(recipients(install), `DBS Connect: ${host(install)} is receiving events again`, [`${install} is reachable again. It couldn't be reached from ${when(d.since)} to ${when(Date.now())}.`, "Events received in that time are being delivered now; nothing is needed from you."]);
  try { enqueue(install, { object: "dbs_connect_notice", notice: { kind: "recovered", since: new Date(d.since).toISOString(), until: new Date().toISOString(), held: q.filter((x) => x.payload.object !== "dbs_connect_notice").length + 1, dropped: s.lost || 0 } }); } catch { /* disk */ }
  s.lost = 0; saveInstalls();
}

let busy = false;
async function pump() {
  if (busy) return; busy = true;
  try {
    for (const [install, q] of queue) {
      let sent = 0;
      for (let i = 0; i < q.length && sent < 100;) {
        const it = q[i];
        const drop = (why) => { q.splice(i, 1); giveUp(install, it, why); };
        if (it.next > Date.now()) { if (it.held) break; i++; continue; }
        if (Date.now() - it.at > MAX_AGE) { drop(`it couldn't be reached for ${MAX_AGE / 3600_000} hours`); continue; }
        const r = await deliver(install, it.payload);
        const s = inst(install);
        if (r.ok) {
          q.splice(i, 1); removeItem(it); sent++;
          if (s.down) recovered(install, s, q);
          continue;
        }
        if (r.permanent) { q.splice(i, 1); giveUp(install, it, r.error, { quiet: r.quiet }); continue; }
        it.tries++; it.next = Date.now() + (BACKOFF[it.tries - 1] ?? 1800_000);
        if (!r.down) {
          // The Suite is up but couldn't handle this one event: retry it for about an hour without holding up the rest
          it.held = false;
          if (it.tries >= 8) { drop(`the Suite kept answering ${r.error}`); continue; }
          try { writeItem(it); } catch { /* the try count lives in memory too */ }
          i++; continue;
        }
        it.held = true;
        try { writeItem(it); } catch { /* the try count lives in memory too */ }
        isDown(install, s, it, q, r.error);
        break; // the Suite is unreachable: keep the order, nothing after this one goes first
      }
      if (!q.length) queue.delete(install);
    }
  } finally { busy = false; }
}
setInterval(() => { pump().catch((e) => console.error("[connect] queue", e)); }, 5000).unref();

// ── Alert email (plain SMTP, no dependencies). SMTP_PORT 465 = TLS from the start; any other port uses STARTTLS
//    (SMTP_TLS=off sends unencrypted, only for a mail relay on the same machine). ──
const SMTP = { tls: env("SMTP_TLS", "on") !== "off", host: env("SMTP_HOST"), port: Number(env("SMTP_PORT", "465")), user: env("SMTP_USER"), pass: env("SMTP_PASS"), from: env("SMTP_FROM") || env("SMTP_USER") };
const mailOn = () => !!(SMTP.host && SMTP.from);
function smtpSend(to, subject, text) {
  const net = require("net"), tls = require("tls");
  return new Promise((resolve, reject) => {
    let sock, buf = "", cur = "", waiters = [];
    const fail = (e) => { try { sock.destroy(); } catch { /* closed */ } reject(e); };
    // A reply is one or more lines; the last one has a space after its 3-digit code ("250 OK"), the others a dash
    const onData = (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, ""); buf = buf.slice(i + 1);
        cur += line + "\n";
        if (/^\d{3}( |$)/.test(line)) { const w = waiters.shift(), text = cur; cur = ""; if (w) w(Number(line.slice(0, 3)), text); }
      }
    };
    const expect = (ok) => new Promise((res, rej) => waiters.push((code, line) => (ok.includes(code) ? res(line) : rej(new Error(`SMTP ${code}: ${line.trim().slice(0, 200)}`)))));
    const cmd = (line, ok) => { const p = expect(ok); sock.write(line + "\r\n"); return p; };
    const attach = (s) => { sock = s; s.setTimeout(30000, () => fail(new Error("SMTP timeout"))); s.on("data", onData); s.on("error", fail); };
    (async () => {
      const implicit = SMTP.tls && SMTP.port === 465;
      attach(implicit ? tls.connect({ host: SMTP.host, port: SMTP.port, servername: SMTP.host }) : net.connect({ host: SMTP.host, port: SMTP.port }));
      await expect([220]);
      await cmd("EHLO dbs-connect", [250]);
      if (SMTP.tls && !implicit) {
        await cmd("STARTTLS", [220]);
        sock.removeListener("data", onData);
        const plain = sock;
        await new Promise((res, rej) => { const t = tls.connect({ socket: plain, servername: SMTP.host }, res); t.on("error", rej); attach(t); });
        await cmd("EHLO dbs-connect", [250]);
      }
      if (SMTP.user) { await cmd("AUTH LOGIN", [334]); await cmd(Buffer.from(SMTP.user).toString("base64"), [334]); await cmd(Buffer.from(SMTP.pass).toString("base64"), [235]); }
      await cmd(`MAIL FROM:<${SMTP.from.replace(/^.*<|>.*$/g, "")}>`, [250]);
      for (const r of to) await cmd(`RCPT TO:<${r}>`, [250, 251]);
      await cmd("DATA", [354]);
      const clean = (x) => String(x).replace(/[\r\n]+/g, " ");
      const msg = [`From: DBS Connect <${SMTP.from.replace(/^.*<|>.*$/g, "")}>`, `To: ${to.join(", ")}`, `Subject: ${clean(subject)}`, `Date: ${new Date().toUTCString()}`,
        `Message-ID: <${crypto.randomBytes(12).toString("hex")}@dbs-connect>`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: 8bit", "",
        ...text.replace(/\r?\n/g, "\r\n").split("\r\n").map((l) => (l.startsWith(".") ? "." + l : l))].join("\r\n");
      await cmd(msg + "\r\n.", [250]);
      await cmd("QUIT", [221]).catch(() => {});
      sock.end(); resolve();
    })().catch(fail);
  });
}
function mail(to, subject, lines) {
  const list = (to || []).filter(Boolean);
  if (!list.length) return;
  if (!mailOn()) { console.warn(`[connect] ALERT (email not set up): ${subject}`); return; }
  smtpSend(list, subject, [...lines, "", "— DBS Connect"].join("\n"))
    .then(() => console.log(`[connect] alert emailed (${list.length}): ${subject}`))
    .catch((e) => console.warn(`[connect] alert email failed: ${e.message} — ${subject}`));
}

function waPage(state) {
  return page("Connect WhatsApp", `<h1>Connect WhatsApp</h1><p>Sign in with Facebook, pick or create your WhatsApp Business account and add your number. It takes about two minutes.</p>
<button id="go">Continue with Facebook</button><div class="e" id="err" role="alert"></div>
<script>
window.fbAsyncInit=function(){FB.init({appId:${JSON.stringify(APP_ID)},autoLogAppEvents:true,xfbml:false,version:${JSON.stringify(VERSION)}});};
var info={},code=null,done=false;
window.addEventListener("message",function(ev){if(!/facebook\\.com$/.test(new URL(ev.origin).hostname))return;try{var d=typeof ev.data==="string"?JSON.parse(ev.data):ev.data;if(d&&d.type==="WA_EMBEDDED_SIGNUP"){if(d.event==="FINISH"||d.event==="FINISH_ONLY_WABA"){info=d.data||{};finish();}else if(d.event==="CANCEL"){show("Sign-up was cancelled"+(d.data&&d.data.current_step?" at "+d.data.current_step:"")+".");}}}catch(e){}});
function show(m){document.getElementById("err").textContent=m;document.getElementById("go").disabled=false;}
function finish(){if(done||!code||!info.waba_id)return;done=true;fetch("/wa/finish",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({state:${JSON.stringify(state)},code:code,wabaId:info.waba_id,phoneNumberId:info.phone_number_id})}).then(function(r){return r.json()}).then(function(d){if(d.redirect)location.href=d.redirect;else show(d.error||"Something went wrong");}).catch(function(){show("Couldn't reach the connect service");});}
document.getElementById("go").onclick=function(){this.disabled=true;document.getElementById("err").textContent="";
FB.login(function(r){if(r.authResponse&&r.authResponse.code){code=r.authResponse.code;setTimeout(finish,300);setTimeout(function(){if(!done)show("WhatsApp didn't send the account details. Try again.");},15000);}else show("Facebook sign-in was cancelled.");},
{config_id:${JSON.stringify(WA_CONFIG_ID)},response_type:"code",override_default_response_type:true,extras:{setup:{},featureType:"",sessionInfoVersion:"3"}});};
</script><script async defer crossorigin="anonymous" src="https://connect.facebook.net/en_US/sdk.js"></script>`);
}

http.createServer((req, res) => { handle(req, res).catch((e) => { console.error("[connect]", e); if (!res.headersSent) send(res, 500, { error: "Server error" }); }); })
  .listen(PORT, () => console.log(`DBS connect service on :${PORT} (${PUBLIC_URL}): ${["facebook", "whatsapp", ...Object.keys(KINDS)].filter(kindOn).join(", ") || "nothing set up yet"}`));
