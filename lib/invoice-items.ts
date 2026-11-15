/** Saved items (products and services) to pick from when writing a quote or invoice. Money in paise. */
import { cleanUnit } from "@/lib/units";
import { createId } from "@paralleldrive/cuid2";
import { getDb } from "@/lib/db";

export interface SavedItem { id: string; name: string; description: string | null; hsn: string | null; unit: string | null; rate: number; gstRate: number; uses: number; createdAt: string; updatedAt: string }

let ready = false;
function d() {
  const g = getDb();
  if (!ready) {
    g.exec(`CREATE TABLE IF NOT EXISTS InvoiceProduct (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, hsn TEXT, unit TEXT,
      rate INTEGER NOT NULL DEFAULT 0, gstRate REAL NOT NULL DEFAULT 18, uses INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_invoiceproduct_name ON InvoiceProduct(name);`);
    ready = true;
  }
  return g;
}

const COLS = "id, name, description, hsn, unit, rate, gstRate, uses, createdAt, updatedAt";

export const savedItems = {
  /** Most used first, then by name. */
  list(q = ""): SavedItem[] {
    const t = q.trim();
    return (t
      ? d().prepare(`SELECT ${COLS} FROM InvoiceProduct WHERE active = 1 AND (name LIKE ? OR hsn LIKE ?) ORDER BY uses DESC, name COLLATE NOCASE LIMIT 500`).all(`%${t}%`, `%${t}%`)
      : d().prepare(`SELECT ${COLS} FROM InvoiceProduct WHERE active = 1 ORDER BY uses DESC, name COLLATE NOCASE LIMIT 500`).all()) as SavedItem[];
  },
  get(id: string): SavedItem | null {
    return (d().prepare(`SELECT ${COLS} FROM InvoiceProduct WHERE id = ? AND active = 1`).get(id) as SavedItem) ?? null;
  },
  findByName(name: string): SavedItem | null {
    return (d().prepare(`SELECT ${COLS} FROM InvoiceProduct WHERE active = 1 AND lower(name) = lower(?)`).get(name.trim()) as SavedItem) ?? null;
  },
  create(v: Omit<SavedItem, "id" | "uses" | "createdAt" | "updatedAt">): SavedItem {
    const id = createId(), now = new Date().toISOString();
    d().prepare("INSERT INTO InvoiceProduct (id, name, description, hsn, unit, rate, gstRate, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(id, v.name, v.description, v.hsn, v.unit, v.rate, v.gstRate, now, now);
    return savedItems.get(id)!;
  },
  update(id: string, v: Omit<SavedItem, "id" | "uses" | "createdAt" | "updatedAt">): SavedItem | null {
    d().prepare("UPDATE InvoiceProduct SET name=?, description=?, hsn=?, unit=?, rate=?, gstRate=?, updatedAt=? WHERE id = ? AND active = 1")
      .run(v.name, v.description, v.hsn, v.unit, v.rate, v.gstRate, new Date().toISOString(), id);
    return savedItems.get(id);
  },
  /** Hidden, not deleted: old documents keep their own copy of each line anyway. */
  remove(id: string) { d().prepare("UPDATE InvoiceProduct SET active = 0, updatedAt = ? WHERE id = ?").run(new Date().toISOString(), id); },
  /** Count a use so popular items float to the top of the picker. */
  used(names: string[]) {
    const s = d().prepare("UPDATE InvoiceProduct SET uses = uses + 1 WHERE active = 1 AND lower(name) = lower(?)");
    for (const n of new Set(names.map((x) => x.trim()).filter(Boolean))) s.run(n);
  },
};

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Validate a request body. Price in paise. */
export function cleanSavedItem(b: Record<string, unknown>): { error: string } | { value: Omit<SavedItem, "id" | "uses" | "createdAt" | "updatedAt"> } {
  const name = str(b.name, 200);
  if (!name) return { error: "Give the item a name" };
  const rate = Math.round(Number(b.rate));
  if (!Number.isFinite(rate) || rate < 0 || rate > 1e12) return { error: "Price must be 0 or more" };
  const gstRate = Number(b.gstRate ?? 18);
  if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) return { error: "GST must be between 0 and 100" };
  return { value: { name, description: str(b.description, 500) || null, hsn: str(b.hsn, 20) || null, unit: cleanUnit(str(b.unit, 20)), rate, gstRate } };
}
