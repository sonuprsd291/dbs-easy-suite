/**
 * Licences: which apps a client's install may use, signed by Marketing with DBS.
 *
 * A licence is `base64url(JSON).base64url(signature)`, signed with an Ed25519 private key that only
 * the issuer has (LICENCE_PRIVATE_KEY in the issuer's own .env). Every install checks it against the
 * public key below, so a client can't change their apps, dates or seats without breaking the signature.
 *
 * - The issuer's own install (it has the private key) may use every app and issues licences in Core settings.
 * - Core stays accessible so admins can activate and renew a licence.
 * - Every other app requires a licence. After expiry and a 7-day grace period, app data is retained.
 */
import crypto from "crypto";
import db, { getDb } from "./db";
import { MODULES, parseEnabled, type ModuleId } from "./modules";

/** The issuer's public key (Ed25519, SPKI DER, base64). Licences signed by anyone else are refused. */
const PUBLIC_KEY = "MCowBQYDK2VwAyEA/lxa/N/4UHckf19/BIxznjz5lxVNN2KOa4xEL4xyh+c=";

/** Until the issuer's key is built in, licensing is off and every app stays available (no install loses anything). */
const CONFIGURED = PUBLIC_KEY.startsWith("MC");

export const LICENCE_KEY = "licence.key";
export const LICENCE_STATUS_INTERVAL_MS = 60_000;
/** How long apps keep working when the issuer can't be reached (an outage or firewall must not lock clients out). */
const LICENCE_STATUS_MAX_AGE_MS = 14 * 24 * 60 * 60_000;
/** After this long without a check, admins are warned. */
const LICENCE_STATUS_WARN_AGE_MS = 24 * 60 * 60_000;
const LICENCE_STATUS_URL = "https://erp.marketingwithdbs.com/api/system/licence/status";
const CLOCK_SKEW_MS = 2 * 60_000;
const GRACE_DAYS = 7;
const SELLABLE = MODULES.filter((m) => !m.core && m.available).map((m) => m.id);

export type LicencePayload = {
  v: 1;
  id: string;
  client: string;
  apps: ModuleId[];
  /** YYYY-MM-DD, last day the extra apps work (plus grace); omitted = never expires */
  expires?: string;
  /** Only valid on this web address (host), e.g. crm.example.com */
  domain?: string;
  /** Most active team members allowed; omitted = no limit */
  users?: number;
  issued: string;
};

export type LicenceState = {
  status: "issuer" | "valid" | "grace" | "expired" | "none" | "invalid" | "revoked" | "unverified";
  message: string;
  licence: LicencePayload | null;
  /** Set when the licence hasn't been checked with the issuer for a while (apps still work until the limit) */
  verifyWarning?: string;
  /** Apps this install may switch on */
  allowed: ModuleId[];
  daysLeft: number | null;
};

const b64u = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
const pubKey = () => crypto.createPublicKey({ key: Buffer.from(PUBLIC_KEY, "base64"), format: "der", type: "spki" });

function privKey() {
  const raw = (process.env.LICENCE_PRIVATE_KEY ?? "").trim();
  if (!raw) return null;
  try {
    const k = crypto.createPrivateKey({ key: Buffer.from(raw, "base64"), format: "der", type: "pkcs8" });
    // Only the matching private key makes this the issuer
    const probe = Buffer.from("dbs-licence-probe");
    return crypto.verify(null, probe, pubKey(), crypto.sign(null, probe, k)) ? k : null;
  } catch { return null; }
}
export const isIssuer = () => CONFIGURED && !!privKey();

/** Sign a licence (issuer only). */
export function issueLicence(p: Omit<LicencePayload, "v" | "id" | "issued">): string {
  const k = privKey();
  if (!k) throw new Error("This install can't issue licences");
  const payload: LicencePayload = {
    v: 1, id: crypto.randomBytes(6).toString("hex"), client: p.client.trim().slice(0, 120),
    apps: [...new Set(p.apps.filter((a) => SELLABLE.includes(a)))],
    ...(p.expires ? { expires: p.expires } : {}), ...(p.domain ? { domain: p.domain.trim().toLowerCase() } : {}),
    ...(p.users ? { users: Math.max(1, Math.floor(p.users)) } : {}),
    issued: new Date().toISOString().slice(0, 10),
  };
  return signPayload(payload, k);
}

function signPayload(payload: object, key: crypto.KeyObject): string {
  const body = Buffer.from(JSON.stringify(payload));
  return `${b64u(body)}.${b64u(crypto.sign(null, body, key))}`;
}

function verifyPayload(token: string): unknown {
  const parts = token.split(".");
  if (parts.length !== 2 || !parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))) return null;
  const body = unb64u(parts[0]);
  if (!crypto.verify(null, body, pubKey(), unb64u(parts[1]))) return null;
  return JSON.parse(body.toString("utf8"));
}

/** Check a licence string. Returns the payload, or why it was refused. */
export function readLicence(key: string): { ok: true; licence: LicencePayload } | { ok: false; error: string } {
  try {
    const p = verifyPayload(key.trim().replace(/\s+/g, "")) as LicencePayload | null;
    if (!p) return { ok: false, error: "This licence key isn't genuine or was changed. Paste the whole key you were sent." };
    if (p.v !== 1 || !isLicenceId(p.id) || !Array.isArray(p.apps)) {
      return { ok: false, error: "This licence is for a newer version. Update the app first." };
    }
    return { ok: true, licence: p };
  } catch {
    return { ok: false, error: "That isn't a licence key. Paste the whole key you were sent." };
  }
}

export const isLicenceId = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{12}$/.test(value);
export const revokedLicenceSetting = (id: string) => `licence.revoked.${id}`;
const statusSetting = (id: string) => `licence.status.${id}`;

type SignedLicenceStatus = {
  type: "dbs-licence-status-v1";
  id: string;
  checkedAt: number;
  revoked: boolean;
};

let backfilled = false;

/** Preserve revocations from the earlier Delete action before the audit log is pruned. */
export function backfillLicenceRevocations() {
  if (backfilled || !isIssuer()) return;
  const rows = getDb().prepare("SELECT detail FROM AuditLog WHERE action = ?").all("licence.delete") as { detail: string | null }[];
  const settings: Record<string, string> = {};
  for (const { detail } of rows) {
    const id = detail?.match(/ \(([a-f0-9]{12})\)$/)?.[1];
    if (id) settings[revokedLicenceSetting(id)] = "1";
  }
  if (Object.keys(settings).length) db.settings.setMany(settings);
  backfilled = true;
}

export function signLicenceStatus(id: string): string | null {
  const key = privKey();
  if (!key) return null;
  backfillLicenceRevocations();
  const status: SignedLicenceStatus = {
    type: "dbs-licence-status-v1", id, checkedAt: Date.now(),
    revoked: db.settings.get(revokedLicenceSetting(id)) === "1",
  };
  return signPayload(status, key);
}

function parseLicenceStatus(raw: string): SignedLicenceStatus | null {
  try {
    const status = verifyPayload(raw) as SignedLicenceStatus | null;
    if (status?.type === "dbs-licence-status-v1" && isLicenceId(status.id)
      && typeof status.revoked === "boolean" && Number.isSafeInteger(status.checkedAt)) return status;
  } catch { /* A failed signature or malformed response cannot enable apps. */ }
  return null;
}

let statusCache: { raw: string; status: SignedLicenceStatus | null } | undefined;
function savedStatus(id: string): SignedLicenceStatus | null {
  const raw = db.settings.get(statusSetting(id));
  if (!raw) return null;
  if (statusCache?.raw !== raw) statusCache = { raw, status: parseLicenceStatus(raw) };
  const status = statusCache?.status;
  return status?.id === id ? status : null;
}

const pendingChecks = new Map<string, Promise<boolean>>();

async function fetchLicenceStatus(id: string): Promise<boolean> {
  try {
    const url = new URL(LICENCE_STATUS_URL);
    url.searchParams.set("id", id);
    const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5_000) });
    if (!response.ok) return false;
    const raw = await response.text();
    const status = parseLicenceStatus(raw);
    const now = Date.now();
    if (!status || status.id !== id || status.checkedAt < now - CLOCK_SKEW_MS || status.checkedAt > now + CLOCK_SKEW_MS) return false;

    return getDb().transaction(() => {
      const previous = savedStatus(id);
      if (previous?.revoked) return true;
      if (previous && status.checkedAt < previous.checkedAt && !status.revoked) return false;
      db.settings.set(statusSetting(id), raw);
      return true;
    }).immediate();
  } catch {
    return false;
  }
}

/** Refresh the installed key in the background or check a candidate before activating it. */
export function refreshLicenceStatus(licenceKey = db.settings.get(LICENCE_KEY)): Promise<boolean> {
  if (!CONFIGURED || !licenceKey || isIssuer()) return Promise.resolve(false);
  const result = readLicence(licenceKey);
  if (!result.ok) return Promise.resolve(false);
  const { id } = result.licence;
  if (savedStatus(id)?.revoked) return Promise.resolve(true);
  const pending = pendingChecks.get(id);
  if (pending) return pending;
  const check = fetchLicenceStatus(id).finally(() => { pendingChecks.delete(id); });
  pendingChecks.set(id, check);
  return check;
}

function installHost(): string {
  try {
    const url = new URL(process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || db.settings.get("app.url") || "");
    return url.protocol === "https:" || url.protocol === "http:" ? url.hostname.toLowerCase().replace(/\.$/, "") : "";
  } catch { return ""; }
}

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function licenceState(now = Date.now(), key = db.settings.get(LICENCE_KEY)): LicenceState {
  if (!CONFIGURED) return { status: "issuer", message: "Licensing isn't switched on yet: every app is available.", licence: null, allowed: SELLABLE, daysLeft: null };
  if (isIssuer()) return { status: "issuer", message: "This is the licence issuer's own install: every app is included.", licence: null, allowed: SELLABLE, daysLeft: null };
  if (!key) return { status: "none", message: "Add a licence key to unlock your apps.", licence: null, allowed: [], daysLeft: null };
  const r = readLicence(key);
  if (!r.ok) return { status: "invalid", message: r.error, licence: null, allowed: [], daysLeft: null };
  const l = r.licence;
  const host = installHost();
  if (l.domain && !host) {
    return { status: "invalid", message: "Set APP_URL to this workspace’s public address to use its domain-bound licence.", licence: l, allowed: [], daysLeft: null };
  }
  if (l.domain && l.domain !== host && !host.endsWith(`.${l.domain}`)) {
    return { status: "invalid", message: `This licence is for ${l.domain}, not ${host}.`, licence: l, allowed: [], daysLeft: null };
  }
  const status = savedStatus(l.id);
  if (status?.revoked) {
    return { status: "revoked", message: "This licence was revoked. Ask Marketing with DBS for a replacement key.", licence: l, allowed: [], daysLeft: null };
  }
  if (!status || status.checkedAt > now + CLOCK_SKEW_MS || now - status.checkedAt >= LICENCE_STATUS_MAX_AGE_MS) {
    return { status: "unverified", message: (status ? "This licence couldn't be checked with Marketing with DBS for 14 days, so apps are locked." : "This licence hasn't been checked with Marketing with DBS yet, so apps are locked.") + " Check this server's internet connection; apps unlock as soon as a check succeeds. New leads and WhatsApp messages are still being saved.", licence: l, allowed: [], daysLeft: null };
  }
  const apps = [...new Set(l.apps.filter((a) => SELLABLE.includes(a)))];
  const st = stateFor(l, apps, now);
  const age = now - status.checkedAt;
  if (age >= LICENCE_STATUS_WARN_AGE_MS && st.allowed.length) {
    const left = Math.max(1, Math.ceil((LICENCE_STATUS_MAX_AGE_MS - age) / 864e5));
    st.verifyWarning = `Couldn't reach Marketing with DBS to check the licence for ${Math.floor(age / 864e5)} day${Math.floor(age / 864e5) === 1 ? "" : "s"}. Check this server's internet connection; apps lock in ${left} day${left === 1 ? "" : "s"} if it can't be checked.`;
  }
  return st;
}

function stateFor(l: LicencePayload, apps: ModuleId[], now: number): LicenceState {
  if (!l.expires) return { status: "valid", message: "Licensed, no expiry.", licence: l, allowed: apps, daysLeft: null };
  const end = Date.parse(`${l.expires}T23:59:59+05:30`);
  const daysLeft = Math.ceil((end - now) / 864e5);
  if (daysLeft >= 0) return { status: "valid", message: `Licensed until ${day(l.expires)}.`, licence: l, allowed: apps, daysLeft };
  if (daysLeft >= -GRACE_DAYS) return { status: "grace", message: `The licence ended on ${day(l.expires)}. Apps lock in ${GRACE_DAYS + daysLeft} day${GRACE_DAYS + daysLeft === 1 ? "" : "s"}; renew to keep them.`, licence: l, allowed: apps, daysLeft };
  return { status: "expired", message: `The licence ended on ${day(l.expires)}. Renew to unlock your apps. Your data is still here.`, licence: l, allowed: [], daysLeft };
}

/**
 * Apps whose incoming data (WhatsApp, Meta lead forms, website forms) is still accepted and stored even while
 * the licence is locked: the screens lock, but leads and messages are never refused or lost.
 * Only an app an admin switched off stops taking data.
 */
export function acceptsIncoming(app: ModuleId): boolean {
  return parseEnabled(db.settings.get("modules.enabled")).includes(app);
}

/** The apps switched on AND licensed. Use this on the server instead of parseEnabled(settings). */
export function enabledModules(): ModuleId[] {
  const allowed = licenceState().allowed;
  return parseEnabled(db.settings.get("modules.enabled")).filter((m) => m === "core" || allowed.includes(m));
}

/** The licence's team-size limit, if any (counts active members). */
export function seatLimit(): { limit: number | null; used: number } {
  const st = licenceState();
  const used = db.user.findAll().filter((u) => u.active).length;
  return { limit: st.status === "issuer" ? null : st.licence?.users ?? null, used };
}
