/** Normalise a list of lead tags: trimmed, unique (case-insensitive), max 12 of 30 chars. */
export function cleanTags(input: unknown): string[] {
  const list = Array.isArray(input) ? input : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of list) {
    const v = String(t ?? "").trim().replace(/\s+/g, " ").slice(0, 30);
    if (v && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); out.push(v); }
  }
  return out.slice(0, 12);
}

export function parseTags(raw: string | null | undefined): string[] {
  try { return raw ? cleanTags(JSON.parse(raw)) : []; } catch { return []; }
}
