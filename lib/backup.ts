import fs from "fs";
import path from "path";
import { getDb, DB_PATH } from "@/lib/db";

export const BACKUP_DIR = /*turbopackIgnore: true*/ process.env.BACKUP_DIR || path.join(/*turbopackIgnore: true*/ path.dirname(DB_PATH), "backups");
const KEEP = Math.max(3, Number(process.env.BACKUP_KEEP_DAYS) || 14);
const NAME = /^crm-\d{8}-\d{4}\.db$/;

export type BackupInfo = { name: string; size: number; createdAt: string };

export function listBackups(): BackupInfo[] {
  try {
    return fs.readdirSync(/*turbopackIgnore: true*/ BACKUP_DIR).flatMap((name) => {
      if (!NAME.test(name)) return [];
      const stat = fs.lstatSync(/*turbopackIgnore: true*/ path.join(BACKUP_DIR, name), { throwIfNoEntry: false });
      return stat?.isFile() ? [{ name, size: stat.size, createdAt: stat.mtime.toISOString() }] : [];
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch { return []; }
}

/** Consistent online copy of the database (safe while the app is running). */
export async function createBackup(): Promise<BackupInfo> {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const name = `crm-${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}.db`;
  const dest = path.join(BACKUP_DIR, name);
  await getDb().backup(dest);
  // Keep the newest KEEP files
  for (const old of listBackups().slice(KEEP)) { try { fs.rmSync(path.join(BACKUP_DIR, old.name), { force: true }); } catch {} }
  const st = fs.statSync(dest);
  return { name, size: st.size, createdAt: st.mtime.toISOString() };
}

/** Called on a timer: makes a backup if the newest one is over 24 hours old. */
export async function backupIfDue() {
  const last = listBackups()[0];
  if (last && Date.now() - Date.parse(last.createdAt) < 23.5 * 3600e3) return;
  await createBackup();
}

export function backupPath(name: string): string | null {
  if (!NAME.test(name)) return null;
  const file = path.join(BACKUP_DIR, name);
  return fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() ? file : null;
}
