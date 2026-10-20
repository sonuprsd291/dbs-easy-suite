/** A lead keeps one main phone/email plus any number of extra ones (stored as JSON arrays in extraPhones / extraEmails). */
export const MAX_EXTRA = 10;

export function parseList(s: string | null | undefined): string[] {
  if (!s) return [];
  try { const a = JSON.parse(s); return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string" && !!x.trim()) : []; } catch { return []; }
}

export const phoneKey = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-10);
export const emailKey = (e: string | null | undefined) => (e ?? "").trim().toLowerCase();

/** Trim, drop blanks, junk and repeats (and anything equal to the main value); at most MAX_EXTRA. */
export function cleanExtras(input: unknown, kind: "phone" | "email", main?: string | null): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>(main ? [kind === "phone" ? phoneKey(main) : emailKey(main)] : []);
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== "string") continue;
    const v = raw.trim().slice(0, 120);
    const k = kind === "phone" ? phoneKey(v) : emailKey(v);
    if (kind === "phone" ? k.length < 7 : !k.includes("@")) continue;
    if (seen.has(k)) continue;
    seen.add(k); out.push(v);
    if (out.length >= MAX_EXTRA) break;
  }
  return out;
}

export const allPhones = (l: { phone?: string | null; extraPhones?: string | null }) => [l.phone, ...parseList(l.extraPhones)].filter((x): x is string => !!x);
export const allEmails = (l: { email?: string | null; extraEmails?: string | null }) => [l.email, ...parseList(l.extraEmails)].filter((x): x is string => !!x);
