/** Checking HSN/SAC codes against the GST portal's list, and finding the code already used on a similar item. */
import { query } from "@/lib/db";

let codes: Map<string, string> | null = null;
/** Loaded on first use: the list is about 1 MB. */
async function list() {
  if (!codes) {
    const { HSN_TSV } = await import("@/lib/hsn-data");
    codes = new Map(HSN_TSV.split("\n").map((l) => { const i = l.indexOf("\t"); return [l.slice(0, i), l.slice(i + 1)]; }));
  }
  return codes;
}
const digits = (s: string) => s.replace(/\D/g, "");

/** The official description, with its heading when the line itself only says "Other". Null when the code isn't on the list. */
export async function hsnDescription(code: string): Promise<string | null> {
  const m = await list(), c = digits(code), own = m.get(c);
  if (own === undefined || c.length < 4) return null;
  if (!/^[\s-]*others?\b[\s:.-]*$/i.test(own)) return own;
  for (let n = c.length - 2; n >= 4; n -= 2) { const up = m.get(c.slice(0, n)); if (up && !/^[\s-]*others?\b[\s:.-]*$/i.test(up)) return `${up} (other)`; }
  return own;
}

/** The first suggested code that is on the list; a longer code that isn't there falls back to its 6- or 4-digit heading. */
export async function officialCode(candidates: string[]): Promise<{ code: string; description: string; shortened: boolean } | null> {
  const all = candidates.map(digits);
  for (const c of all) { const d = await hsnDescription(c); if (d) return { code: c, description: d, shortened: false }; }
  for (const c of all) for (const n of [6, 4]) {
    if (c.length <= n) continue;
    const d = await hsnDescription(c.slice(0, n));
    if (d) return { code: c.slice(0, n), description: d, shortened: true };
  }
  return null;
}

/** An item's name without sizes and punctuation, so "Steel Bottle 1L" and "steel bottle (500 ml)" count as the same thing. */
export function itemKey(name: string) {
  return name.toLowerCase().normalize("NFKC").replace(/\d+(\.\d+)?\s*(ml|ltrs?|litres?|l|kgs?|gms?|g|mm|cm|mtrs?|m|inch|in|ft|pcs?|w|v)\b/g, " ")
    .split(/[^\p{L}\p{M}\p{N}]+/u).filter((t) => t && !/\d/.test(t)).sort().join(" ");
}

/** The code already on your own items of the same kind, when they agree and it's a real code. */
export async function ownItemCode(name: string): Promise<{ hsn: string; gstRate: number | null; unit: string; item: string; description: string } | null> {
  const key = itemKey(name);
  if (!key) return null;
  let rows: { name: string; hsn: string; gstRate: number; unit: string | null }[] = [];
  try { rows = query("SELECT name, hsn, gstRate, unit FROM InvoiceProduct WHERE active = 1 AND COALESCE(hsn, '') <> '' ORDER BY updatedAt DESC LIMIT 5000"); } catch { return null; /* no items yet */ }
  const same = rows.filter((r) => itemKey(r.name) === key);
  if (!same.length || new Set(same.map((r) => digits(r.hsn))).size > 1) return null;
  const description = await hsnDescription(same[0].hsn);
  if (!description) return null;
  return { hsn: digits(same[0].hsn), gstRate: new Set(same.map((r) => r.gstRate)).size === 1 ? same[0].gstRate : null, unit: same[0].unit ?? "", item: same[0].name, description };
}
