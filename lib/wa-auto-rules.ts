/** Keyword-reply matching and message filling for WhatsApp auto-replies (pure, safe in the browser). */
export type KeywordRule = { id: string; keywords: string; match: "contains" | "exact"; reply: string; on: boolean };

export const DEFAULT_WELCOME = "Hi {{name}}, thanks for messaging {{business}}! How can we help you today?";
export const DEFAULT_OPT_OUT = "You won't get offers or updates from us on WhatsApp any more. Reply START if you change your mind.";
export const DEFAULT_OPT_IN = "Welcome back! You'll get our updates on WhatsApp again. Reply STOP any time to stop them.";

export const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();

/** The first enabled rule that matches the message. Keywords are comma-separated; "contains" matches whole words. */
export function matchRule(text: string, rules: KeywordRule[]): KeywordRule | null {
  const t = norm(text);
  if (!t) return null;
  for (const r of rules) {
    if (!r.on) continue;
    for (const kw of r.keywords.split(",").map(norm).filter(Boolean)) {
      if (r.match === "exact" ? t === kw : ` ${t} `.includes(` ${kw} `)) return r;
    }
  }
  return null;
}

export function fillAuto(text: string, name: string | null, business: string) {
  return text
    .replace(/\{\{\s*(name|first_name)\s*\}\}/g, (name ?? "").trim().split(/\s+/)[0] || "there")
    .replace(/\{\{\s*business\s*\}\}/g, business)
    .replace(/[ \t]{2,}/g, " ").trim();
}
