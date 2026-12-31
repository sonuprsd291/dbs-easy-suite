/**
 * The CRM's Ads tab: the connection to the DBS Marketing Hub. The Hub reads Google Ads and Meta, drafts changes and applies
 * them within the client's limits; this app never talks to the ad platforms itself.
 *
 * The key is made in the Hub for one client: it opens that client's ads and nothing else. It stays on the server.
 *   GET <hub>/api/suite/ads?start=&end= → HubAds (lib/paid-rules.ts)
 * Ad changes are approved in the Hub; this app only links there.
 */
import db from "@/lib/db";
import { parseHubAds, type HubAds, type Range } from "@/lib/paid-rules";

const SETTING = "paid.hubs";
export const HUB_KEY = /^dbs_ads_[A-Za-z0-9_-]{20,100}$/;

export class HubError extends Error { constructor(message: string, public status = 502) { super(message); } }

/** A public https address, without path or sign-in details; null when it isn't one. */
export function cleanHubUrl(v: unknown): string | null {
  if (typeof v !== "string" || !v.trim()) return null;
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(v.trim()) ? v.trim() : `https://${v.trim()}`), h = u.hostname.toLowerCase();
    if (process.env.NODE_ENV !== "production" && u.protocol === "http:" && h === "127.0.0.1") return u.origin; // local development and tests
    if (u.protocol !== "https:" || u.username || u.password || !h.includes(".") || h.startsWith("[") || /^[\d.]+$/.test(h) || /\.(local|internal|localhost)$/.test(h)) return null;
    return u.origin;
  } catch { return null; }
}

/** One client's ads. `own`: they bring leads into this workspace's CRM (at most one). An agency's workspace holds several. */
export type Connection = { id: string; client: string; url: string; key: string; own: boolean };
export function connections(): Connection[] {
  try { const v = JSON.parse(db.settings.get(SETTING) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
const store = (list: Connection[]) => { if (list.length) db.settings.set(SETTING, JSON.stringify(list)); else db.settings.delete(SETTING); };
/** The chosen client; an id that isn't connected finds nothing rather than someone else's ads. */
export const connection = (id: string | null) => { const all = connections(); return id ? all.find((c) => c.id === id) ?? null : all.find((c) => c.own) ?? all[0] ?? null; };
/** Adds a client, or replaces their key. */
export function saveConnection(c: Connection) {
  const all = connections().map((x) => (c.own ? { ...x, own: false } : x)), i = all.findIndex((x) => x.id === c.id);
  if (i >= 0) all[i] = c; else all.push(c);
  store(all.sort((a, b) => Number(b.own) - Number(a.own) || a.client.localeCompare(b.client)));
}
export const removeConnection = (id: string) => store(connections().filter((c) => c.id !== id));

type Target = Pick<Connection, "url" | "key">;
async function ask(c: Target, path: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(c.url + path, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000), headers: { Authorization: `Bearer ${c.key}` } });
  } catch { throw new HubError("The Marketing Hub didn't answer. Try again in a minute."); }
  if (res.status === 401) throw new HubError("The Marketing Hub no longer accepts this key. Ask your agency for a new one.");
  if (!res.ok) throw new HubError(res.status === 404 ? "The Marketing Hub doesn't have this. It may need an update." : "The Marketing Hub had a problem. Try again in a minute.");
  return res.json().catch(() => null);
}

export async function readHubAds(c: Target, r: Range): Promise<HubAds> {
  const ads = parseHubAds(await ask(c, `/api/suite/ads?${new URLSearchParams(r)}`));
  if (!ads) throw new HubError("The Marketing Hub sent something this app can't read. It may need an update.");
  return ads;
}

/** The same, at most 10 minutes old: opening one lead after another shouldn't ask the Hub each time. */
const recent = new Map<string, { at: number; ads: Promise<HubAds> }>();
export function recentHubAds(c: Target, r: Range): Promise<HubAds> {
  const k = `${c.key}|${r.start}|${r.end}`, now = Date.now(), had = recent.get(k);
  if (had && now - had.at < 600_000) return had.ads;
  for (const [x, v] of recent) if (now - v.at >= 600_000) recent.delete(x);
  const ads = readHubAds(c, r);
  recent.set(k, { at: now, ads });
  ads.catch(() => recent.delete(k));
  return ads;
}

/** Where this client's ad changes are approved */
export const approvalsPage = (c: Connection) => `${c.url}/inbox?${new URLSearchParams({ tab: "ads", client: c.id })}`;
