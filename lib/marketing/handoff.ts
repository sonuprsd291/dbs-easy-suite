/** Carrying on in the other app when a series ends without an answer. The rule only; lib/marketing/journeys.ts acts on it. */
export type Channel = "email" | "whatsapp";
/** `id` = the series in the other app. `who`: "unseen" = only people who opened (or read) none of it; "all" = everyone who didn't reply */
export type Handoff = { id: string; days: number; who: "unseen" | "all" };

export function cleanHandoff(v: unknown): Handoff | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  if (typeof o.id !== "string" || !o.id) return null;
  return { id: o.id.slice(0, 40), days: Math.max(0, Math.min(60, Math.round(Number(o.days) || 0))), who: o.who === "all" ? "all" : "unseen" };
}
export const parseHandoff = (raw: string | null | undefined): Handoff | null => { try { return cleanHandoff(JSON.parse(raw || "null")); } catch { return null; } };
/** A new rule is for people who finish from now on, not for everyone who ever did */
export const startsFresh = (was: Handoff | null, is: Handoff | null) => !!is && is.id !== was?.id;
