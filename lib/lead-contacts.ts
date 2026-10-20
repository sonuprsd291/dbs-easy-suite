/** A lead keeps one main phone/email plus any number of extra ones (stored as JSON arrays in extraPhones / extraEmails). */
export const MAX_EXTRA = 10;

export const LABELS = ["Personal", "Business", "Home", "Other"] as const;
export type Entry = { v: string; label?: string };
export const cleanLabel = (l: unknown): string | undefined => (typeof l === "string" && (LABELS as readonly string[]).includes(l) ? l : undefined);

/** Stored items are either plain strings (older data) or { v, label }. */
export function parseEntries(s: string | null | undefined): Entry[] {
  if (!s) return [];
  try {
    const a = JSON.parse(s);
    if (!Array.isArray(a)) return [];
    return a.flatMap((x): Entry[] => typeof x === "string" ? (x.trim() ? [{ v: x }] : [])
      : x && typeof x.v === "string" && x.v.trim() ? [{ v: x.v, ...(cleanLabel(x.label) && { label: cleanLabel(x.label) }) }] : []);
  } catch { return []; }
}
export const parseList = (s: string | null | undefined): string[] => parseEntries(s).map((e) => e.v);

export const phoneKey = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-10);
export const emailKey = (e: string | null | undefined) => (e ?? "").trim().toLowerCase();

/** Trim, drop blanks, junk and repeats (and anything equal to the main value); at most MAX_EXTRA. */
export function cleanExtras(input: unknown, kind: "phone" | "email", main?: string | null): Entry[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>(main ? [kind === "phone" ? phoneKey(main) : emailKey(main)] : []);
  const out: Entry[] = [];
  for (const raw of input) {
    const val = typeof raw === "string" ? raw : raw && typeof raw === "object" ? (raw as Entry).v : undefined;
    if (typeof val !== "string") continue;
    const v = val.trim().slice(0, 120);
    const k = kind === "phone" ? phoneKey(v) : emailKey(v);
    if (kind === "phone" ? k.length < 7 : !k.includes("@")) continue;
    if (seen.has(k)) continue;
    seen.add(k);
    const label = typeof raw === "object" ? cleanLabel((raw as Entry).label) : undefined;
    out.push(label ? { v, label } : { v });
    if (out.length >= MAX_EXTRA) break;
  }
  return out;
}

export const allPhones = (l: { phone?: string | null; extraPhones?: string | null }) => [l.phone, ...parseList(l.extraPhones)].filter((x): x is string => !!x);
export const allEmails = (l: { email?: string | null; extraEmails?: string | null }) => [l.email, ...parseList(l.extraEmails)].filter((x): x is string => !!x);
