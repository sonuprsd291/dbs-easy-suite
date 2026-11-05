/**
 * Meta Instant Form multiple-choice answers arrive as option keys like "brand_owner_(private_label)".
 * Show them the way a person would write them; the stored value is left alone.
 */
export function prettyValue(v: string): string {
  if (!v || /\s/.test(v) || !v.includes("_") || !/^[\w()&+\-./]+$/.test(v)) return v;
  const s = v.replace(/_+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
