/**
 * Everyday AI help used across the apps (writing, summaries, suggestions), on top of the models in Settings → AI.
 * Every feature checks `aiConfigured()` first and shows nothing when no model is set up.
 */
import { aiConfigured, aiGenerate, type AiFile } from "@/lib/ai";
import { getBrand } from "@/lib/config";
export { aiConfigured };

/** A few requests a minute per person is plenty for a person; stops a stuck page or script from running up the bill. */
const hits = new Map<string, number[]>();
export function aiLimited(userId: string, max = 30, windowMs = 10 * 60_000) {
  const now = Date.now();
  const list = (hits.get(userId) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) { hits.set(userId, list); return true; }
  list.push(now); hits.set(userId, list);
  if (hits.size > 5000) hits.clear();
  return false;
}

const house = () => `You help the team of ${getBrand().name}, a business in India, inside their business software. Write in clear, simple Indian English unless asked for another language. No markdown, no emojis unless the text already has them, no preamble.`;

export const WRITE_ACTIONS = {
  improve: "Improve this text: fix grammar and spelling, make it clear and natural. Keep the meaning, facts, names, numbers and language.",
  shorter: "Make this text shorter and to the point. Keep every fact, name and number.",
  polite: "Rewrite this text to sound polite and warm, but still direct. Keep every fact, name and number.",
  formal: "Rewrite this text in a professional, formal business tone. Keep every fact, name and number.",
  hindi: "Translate this text into simple, natural Hindi (Devanagari). Keep names, numbers and product names as they are.",
  english: "Translate this text into simple, natural English. Keep names, numbers and product names as they are.",
  hinglish: "Rewrite this text in Hinglish (Hindi written in English letters, as people type on WhatsApp). Keep names and numbers.",
} as const;
export type WriteAction = keyof typeof WRITE_ACTIONS;

/** Only the rewritten text, without quotes or "Here is…". */
function clean(s: string) {
  let t = s.trim().replace(/^```[a-z]*\n?|\n?```$/g, "").trim();
  t = t.replace(/^(here is|here's|sure[,!]?|rewritten|revised)[^:\n]*:\s*/i, "");
  if (t.length > 1 && t.startsWith("\"") && t.endsWith("\"")) t = t.slice(1, -1);
  return t.trim();
}

export async function aiWrite(text: string, action: WriteAction, purpose = "") {
  const out = await aiGenerate(`${house()}
${WRITE_ACTIONS[action]}${purpose ? `\nWhere it's used: ${purpose}.` : ""}
Reply with the new text only.

Text:
${text.slice(0, 6000)}`, { maxTokens: 2048 });
  return clean(out);
}

/** Free text from a prompt (a summary, a draft message…), with the house rules. */
export async function aiText(task: string, data: string, maxTokens = 1200) {
  return clean(await aiGenerate(`${house()}\n${task}\n\n${data.slice(0, 20000)}`, { maxTokens }));
}

/** JSON from a prompt (optionally reading images/PDFs). Returns null if the reply isn't valid JSON. */
export async function aiJson<T>(task: string, data = "", files?: AiFile[], maxTokens = 2048): Promise<T | null> {
  const out = await aiGenerate(`${house()}\n${task}\nReply with JSON only, no other text.${data ? `\n\n${data.slice(0, 20000)}` : ""}`, { json: true, files, maxTokens });
  const a = out.search(/[[{]/), b = Math.max(out.lastIndexOf("}"), out.lastIndexOf("]"));
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(out.slice(a, b + 1)) as T; } catch { return null; }
}

/** A short, friendly error for the person (the model list and reasons go to the server log). */
export function aiError(e: unknown) {
  const m = e instanceof Error ? e.message : "";
  return /Settings → AI/.test(m) ? m : "The AI couldn't answer just now. Try again in a minute.";
}
