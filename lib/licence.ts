/**
 * Licences: which apps a client's install may use, signed by Marketing with DBS.
 *
 * A licence is `base64url(JSON).base64url(signature)`, signed with an Ed25519 private key that only
 * the issuer has (LICENCE_PRIVATE_KEY in the issuer's own .env). Every install checks it against the
 * public key below, so a client can't change their apps, dates or seats without breaking the signature.
 *
 * - The issuer's own install (it has the private key) may use every app and issues licences in Core settings.
 * - Without a valid licence an install gets the CRM only.
 * - After the expiry date (plus a 7-day grace) the extra apps lock; the CRM and all data stay.
 */
import crypto from "crypto";
import db from "./db";
import { MODULES, parseEnabled, type ModuleId } from "./modules";

/** The issuer's public key (Ed25519, SPKI DER, base64). Licences signed by anyone else are refused. */
const PUBLIC_KEY = "MCowBQYDK2VwAyEA/lxa/N/4UHckf19/BIxznjz5lxVNN2KOa4xEL4xyh+c=";

/** Until the issuer's key is built in, licensing is off and every app stays available (no install loses anything). */
const CONFIGURED = PUBLIC_KEY.startsWith("MC");

export const LICENCE_KEY = "licence.key";
const GRACE_DAYS = 7;
const SELLABLE = MODULES.filter((m) => !m.core && m.available).map((m) => m.id);
/** What an install without a licence gets. */
const FREE: ModuleId[] = ["crm"];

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
  status: "issuer" | "valid" | "grace" | "expired" | "none" | "invalid";
  message: string;
  licence: LicencePayload | null;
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
  const body = Buffer.from(JSON.stringify(payload));
  return `${b64u(body)}.${b64u(crypto.sign(null, body, k))}`;
}

/** Check a licence string. Returns the payload, or why it was refused. */
export function readLicence(key: string): { ok: true; licence: LicencePayload } | { ok: false; error: string } {
  const [a, b] = key.trim().replace(/\s+/g, "").split(".");
  if (!a || !b) return { ok: false, error: "That isn't a licence key. Paste the whole key you were sent." };
  try {
    const body = unb64u(a);
    if (!crypto.verify(null, body, pubKey(), unb64u(b))) return { ok: false, error: "This licence key isn't genuine or was changed." };
    const p = JSON.parse(body.toString("utf8")) as LicencePayload;
    if (p.v !== 1 || !Array.isArray(p.apps)) return { ok: false, error: "This licence is for a newer version. Update the app first." };
    return { ok: true, licence: p };
  } catch {
    return { ok: false, error: "That isn't a licence key. Paste the whole key you were sent." };
  }
}

function installHost(): string {
  try { return new URL(process.env.APP_URL || db.settings.get("app.url") || "").host.toLowerCase(); } catch { return ""; }
}

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function licenceState(now = Date.now()): LicenceState {
  if (!CONFIGURED) return { status: "issuer", message: "Licensing isn't switched on yet: every app is available.", licence: null, allowed: SELLABLE, daysLeft: null };
  if (isIssuer()) return { status: "issuer", message: "This is the licence issuer's own install: every app is included.", licence: null, allowed: SELLABLE, daysLeft: null };
  const key = db.settings.get(LICENCE_KEY);
  if (!key) return { status: "none", message: "No licence yet: the CRM is included. Add a licence key to use other apps.", licence: null, allowed: FREE, daysLeft: null };
  const r = readLicence(key);
  if (!r.ok) return { status: "invalid", message: r.error, licence: null, allowed: FREE, daysLeft: null };
  const l = r.licence;
  const host = installHost();
  if (l.domain && host && l.domain !== host && !host.endsWith(`.${l.domain}`)) {
    return { status: "invalid", message: `This licence is for ${l.domain}, not ${host}.`, licence: l, allowed: FREE, daysLeft: null };
  }
  const apps = [...new Set<ModuleId>([...FREE, ...l.apps.filter((a) => SELLABLE.includes(a))])];
  if (!l.expires) return { status: "valid", message: "Licensed, no expiry.", licence: l, allowed: apps, daysLeft: null };
  const end = Date.parse(`${l.expires}T23:59:59+05:30`);
  const daysLeft = Math.ceil((end - now) / 864e5);
  if (daysLeft >= 0) return { status: "valid", message: `Licensed until ${day(l.expires)}.`, licence: l, allowed: apps, daysLeft };
  if (daysLeft >= -GRACE_DAYS) return { status: "grace", message: `The licence ended on ${day(l.expires)}. Apps lock in ${GRACE_DAYS + daysLeft} day${GRACE_DAYS + daysLeft === 1 ? "" : "s"}; renew to keep them.`, licence: l, allowed: apps, daysLeft };
  return { status: "expired", message: `The licence ended on ${day(l.expires)}. The CRM and all your data are still here; renew to use the other apps again.`, licence: l, allowed: FREE, daysLeft };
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
