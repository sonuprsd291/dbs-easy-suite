import fs from "fs";
import path from "path";
import crypto from "crypto";
import db, { getDb, DB_PATH } from "@/lib/db";

/**
 * Snapshots of every connection setting and token (Meta, Instagram & Facebook, WhatsApp, Google, email, LinkedIn).
 * One is saved before each one-click connect or disconnect, so a wrong connection can be undone with one click.
 * Kept as files beside the database (not in Settings), so the settings API never returns the tokens.
 */
const DIR = /*turbopackIgnore: true*/ process.env.SNAPSHOT_DIR || path.join(/*turbopackIgnore: true*/ path.dirname(DB_PATH), "connection-snapshots");
const KEEP = 30;
const NAME = /^snap-(\d{13})-([a-f0-9]{6})\.json$/;
const PREFIXES = ["meta.", "social.", "wa.", "google.", "mail.", "linkedin."];
const EXTRA = new Set(["connect.googleRefreshToken", "login.googleVia"]);
const isKey = (k: string) => PREFIXES.some((p) => k.startsWith(p)) || EXTRA.has(k);

type Snap = { at: string; reason: string; values: Record<string, string> };
export type SnapshotInfo = { id: string; at: string; reason: string; keys: number };

function current(): Record<string, string> {
  return Object.fromEntries(Object.entries(db.settings.getAll()).filter(([k]) => isKey(k)).sort(([a], [b]) => a.localeCompare(b)));
}

function read(id: string): Snap | null {
  if (!NAME.test(id)) return null;
  try { return JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ path.join(DIR, id), "utf8")) as Snap; } catch { return null; }
}

export function listSnapshots(): SnapshotInfo[] {
  let names: string[] = [];
  try { names = fs.readdirSync(/*turbopackIgnore: true*/ DIR).filter((n) => NAME.test(n)); } catch { return []; }
  return names.sort().reverse().flatMap((id) => {
    const s = read(id);
    return s ? [{ id, at: s.at, reason: s.reason, keys: Object.keys(s.values).length }] : [];
  });
}

const same = (a: Record<string, string>, b: Record<string, string>) => JSON.stringify(a) === JSON.stringify(b);

/** Saves the current connection settings. Skips the copy when nothing changed since the last one. */
export function saveSnapshot(reason: string): SnapshotInfo {
  const values = current();
  const last = listSnapshots()[0];
  if (last) { const s = read(last.id); if (s && same(s.values, values)) return last; }
  fs.mkdirSync(/*turbopackIgnore: true*/ DIR, { recursive: true, mode: 0o700 });
  const at = new Date();
  const id = `snap-${at.getTime()}-${crypto.randomBytes(3).toString("hex")}.json`;
  fs.writeFileSync(/*turbopackIgnore: true*/ path.join(DIR, id), JSON.stringify({ at: at.toISOString(), reason, values } satisfies Snap), { mode: 0o600 });
  for (const old of listSnapshots().slice(KEEP)) { try { fs.rmSync(/*turbopackIgnore: true*/ path.join(DIR, old.id), { force: true }); } catch {} }
  return { id, at: at.toISOString(), reason, keys: Object.keys(values).length };
}

/** Puts every connection setting back as it was in that snapshot (saving the present state first). */
export function restoreSnapshot(id: string): { restored: number; removed: number } {
  const s = read(id);
  if (!s) throw new Error("That snapshot wasn't found");
  saveSnapshot("Before a restore");
  const d = getDb();
  const now = current();
  const up = d.prepare("INSERT INTO Settings (key, value, updatedAt) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt");
  const del = d.prepare("DELETE FROM Settings WHERE key = ?");
  let restored = 0, removed = 0;
  d.transaction(() => {
    for (const k of Object.keys(now)) if (!(k in s.values) && isKey(k)) { del.run(k); removed++; }
    for (const [k, v] of Object.entries(s.values)) if (isKey(k) && now[k] !== v) { up.run(k, v); restored++; }
  })();
  return { restored, removed };
}
