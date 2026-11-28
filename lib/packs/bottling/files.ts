/** Private Label Plant pack: photos on goods receipts (supplier invoice, damaged goods) and dispatches (signed challan, damage). */
import fs from "fs";
import path from "path";
import { createId } from "@paralleldrive/cuid2";
import { UPLOAD_DIR } from "@/lib/db";
import { bd } from "./db";

export type PlantFile = { id: string; refType: "grn" | "disp"; refId: string; kind: string; mime: string; size: number; createdBy: string | null; createdAt: string };
export const FILE_KINDS: Record<PlantFile["refType"], Record<string, string>> = {
  grn: { invoice: "Supplier invoice", damaged: "Damaged goods", other: "Other" },
  disp: { challan: "Signed challan", damaged: "Damaged goods", other: "Other" },
};
export const IMAGES = new Set(["image/png", "image/jpeg", "image/webp"]);
export const MAX_PHOTO = 8 * 1024 * 1024;
const MAX_PER_REF = 12;

let ready = false;
function fd() {
  const g = bd();
  if (!ready) { g.exec("CREATE TABLE IF NOT EXISTS BtlFile (id TEXT PRIMARY KEY, refType TEXT NOT NULL, refId TEXT NOT NULL, kind TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, createdBy TEXT, createdAt TEXT NOT NULL); CREATE INDEX IF NOT EXISTS idx_btlfile_ref ON BtlFile(refType, refId);"); ready = true; }
  return g;
}
const filePath = (id: string) => path.join(UPLOAD_DIR, `btl-${id}`);

export const plantFiles = {
  list(refType: string, refId: string): PlantFile[] { return fd().prepare("SELECT * FROM BtlFile WHERE refType = ? AND refId = ? ORDER BY createdAt").all(refType, refId) as PlantFile[]; },
  byRefs(refType: string): Map<string, PlantFile[]> {
    const m = new Map<string, PlantFile[]>();
    for (const f of fd().prepare("SELECT * FROM BtlFile WHERE refType = ? ORDER BY createdAt").all(refType) as PlantFile[]) m.set(f.refId, [...(m.get(f.refId) ?? []), f]);
    return m;
  },
  get(id: string) { return (fd().prepare("SELECT * FROM BtlFile WHERE id = ?").get(id) as PlantFile | undefined) ?? null; },
  add(v: { refType: PlantFile["refType"]; refId: string; kind: string; mime: string; data: Buffer }, userId: string): PlantFile | string {
    if (!FILE_KINDS[v.refType]?.[v.kind]) return "Unknown photo type";
    if (!IMAGES.has(v.mime)) return "Use a photo (JPG, PNG or WebP)";
    if (v.data.length > MAX_PHOTO) return "The photo is larger than 8 MB";
    if (plantFiles.list(v.refType, v.refId).length >= MAX_PER_REF) return `Up to ${MAX_PER_REF} photos each`;
    const id = createId();
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    fs.writeFileSync(filePath(id), v.data);
    fd().prepare("INSERT INTO BtlFile (id, refType, refId, kind, mime, size, createdBy, createdAt) VALUES (?,?,?,?,?,?,?,?)").run(id, v.refType, v.refId, v.kind, v.mime, v.data.length, userId, new Date().toISOString());
    return plantFiles.get(id)!;
  },
  read(id: string): Buffer | null { try { return fs.readFileSync(filePath(id)); } catch { return null; } },
  remove(id: string) { fd().prepare("DELETE FROM BtlFile WHERE id = ?").run(id); try { fs.rmSync(filePath(id), { force: true }); } catch {} },
};
