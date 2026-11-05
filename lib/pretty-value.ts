/**
 * Meta Instant Form multiple-choice answers arrive as option keys like "brand_owner_(private_label)"
 * or "5,000–10,000_units". Show them the way a person would write them; the stored value is left alone.
 */
export function prettyValue(v: string): string {
  // Only touch single "words" joined by underscores: leave sentences, links and emails alone
  if (!v || /\s/.test(v) || !v.includes("_") || /@|:\/\//.test(v)) return v;
  const s = v.replace(/_+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
