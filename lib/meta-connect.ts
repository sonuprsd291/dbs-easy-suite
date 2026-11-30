/**
 * "Continue with Facebook" / "Connect WhatsApp" through the DBS Meta connect service (services/meta-connect).
 *
 * 1. start(): a secret nonce is kept here; only its hash goes in the browser link to the connect service.
 * 2. The admin signs in with Facebook there; the service redirects back to /settings/meta-connect?handoff=…
 * 3. collect(): server to server, the install proves it started (the nonce) and receives the tokens once.
 * 4. register(): the install tells the service which Page / Instagram / WhatsApp account ids are its own, plus a
 *    callback URL and a secret, so Meta's webhooks are forwarded here (app/api/meta/relay), signed.
 */
import crypto from "crypto";
import db from "@/lib/db";

export const DEFAULT_CONNECT_URL = "https://connect.marketingwithdbs.com";
export const connectUrl = () => (db.settings.get("meta.connectUrl") || process.env.META_CONNECT_URL || DEFAULT_CONNECT_URL).replace(/\/+$/, "");

type Kind = "facebook" | "whatsapp";
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("base64url");

export function start(kind: Kind, origin: string): string {
  const nonce = crypto.randomBytes(24).toString("base64url");
  db.settings.set(`metaConnect.${kind}`, JSON.stringify({ nonce, at: Date.now() }));
  const u = new URL(`${connectUrl()}/start`);
  u.search = new URLSearchParams({ kind, install: origin, nh: sha(nonce) }).toString();
  return u.toString();
}

function nonceFor(kind: Kind): string | null {
  try {
    const v = JSON.parse(db.settings.get(`metaConnect.${kind}`) || "null") as { nonce: string; at: number } | null;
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
export type FbResult = { kind: "facebook"; pages: FbPage[] };
export type WaResult = { kind: "whatsapp"; wabaId: string; phoneNumberId: string; token: string; pin: string | null; displayPhone: string | null; verifiedName: string | null };

// The result can be collected only once, so keep it while the admin picks a Page (10 minutes)
const results = new Map<string, { at: number; r: FbResult | WaResult }>();

export async function collect(kind: Kind, handoff: string): Promise<FbResult | WaResult> {
  const kept = results.get(handoff);
  if (kept && Date.now() - kept.at < 10 * 60 * 1000) return kept.r;
  const nonce = nonceFor(kind);
  if (!nonce) throw new Error("This connection expired. Start again.");
  const r = await post<FbResult | WaResult>("/exchange", { handoff, nonce });
  if (r.kind !== kind) throw new Error("Unexpected result from the connect service");
  results.set(handoff, { at: Date.now(), r });
  return r;
}

/** Ask the connect service to forward Meta's events for these accounts to this install */
export async function register(kind: Kind, handoff: string, ids: string[], origin: string) {
  const nonce = nonceFor(kind);
  if (!nonce) throw new Error("This connection expired. Start again.");
  let secret = db.settings.get("meta.relaySecret");
  if (!secret) { secret = crypto.randomBytes(32).toString("base64url"); db.settings.set("meta.relaySecret", secret); }
  await post("/register", { handoff, nonce, ids, callback: `${origin}/api/meta/relay`, secret });
  results.delete(handoff);
  db.settings.set(`metaConnect.${kind}`, "");
}

/** A relayed event is genuine when it's signed with our secret and recent */
export function verifyRelay(raw: string, ts: string | null, sig: string | null): boolean {
  const secret = db.settings.get("meta.relaySecret");
  if (!secret || !ts || !sig || !/^\d+$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > 600) return false;
  const want = Buffer.from("sha256=" + crypto.createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex"));
  const got = Buffer.from(sig);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
