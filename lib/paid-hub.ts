/**
 * DBS Easy Ads: the connection to the DBS Marketing Hub. The Hub reads Google Ads and Meta, drafts changes and applies
 * them within the client's limits; this app never talks to the ad platforms itself.
 *
 * The key is made in the Hub for one client: it opens that client's ads and nothing else. It stays on the server.
 *   GET  <hub>/api/suite/ads?start=&end=          → HubAds (lib/paid-rules.ts)
 *   POST <hub>/api/suite/ads/changes/<id>         { decision, by } → { status, error }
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
async function ask(c: Target, path: string, init: { method?: string; body?: string; timeout: number }): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(c.url + path, {
      method: init.method, body: init.body, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(init.timeout),
      headers: { Authorization: `Bearer ${c.key}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
    });
  } catch { throw new HubError("The Marketing Hub didn't answer. Try again in a minute."); }
  if (res.status === 401) throw new HubError("The Marketing Hub no longer accepts this key. Ask your agency for a new one.");
  if (res.status === 403) throw new HubError("Your agency hasn't allowed approving ad changes from here.", 403);
  if (res.status === 409) throw new HubError("This change was already decided. Refresh to see what's waiting.", 409);
  if (!res.ok) throw new HubError(res.status === 404 ? "The Marketing Hub doesn't have this. It may need an update." : "The Marketing Hub had a problem. Try again in a minute.");
  return res.json().catch(() => null);
}

export async function readHubAds(c: Target, r: Range): Promise<HubAds> {
  const ads = parseHubAds(await ask(c, `/api/suite/ads?${new URLSearchParams(r)}`, { timeout: 20_000 }));
  if (!ads) throw new HubError("The Marketing Hub sent something this app can't read. It may need an update.");
  return ads;
}

/** Approve (the Hub applies it now, within its limits) or reject. The Hub answers "failed" with a reason when the ad platform refuses. */
export async function decideHubChange(c: Target, id: string, decision: "approve" | "reject", by: string): Promise<{ status: "live" | "rejected" | "failed"; error: string | null }> {
  // Longer than a read: the Hub changes the ad account before it answers
  const r = await ask(c, `/api/suite/ads/changes/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ decision, by }), timeout: 60_000 }) as { status?: unknown; error?: unknown } | null;
  if (r?.status !== "live" && r?.status !== "rejected" && r?.status !== "failed") throw new HubError("The Marketing Hub didn't confirm the change. Refresh before trying again.");
  return { status: r.status, error: typeof r.error === "string" ? r.error.slice(0, 500) : null };
}
