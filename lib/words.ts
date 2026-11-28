/**
 * What things are called. An industry pack can rename base words while it's on (Repair: Lead → Customer).
 * The app shell sets the words once the config has loaded (components/layout/app-gate.tsx); screens pass their
 * text through w() when they render.
 */
type Words = Partial<Record<"Lead" | "Leads", string>>;
let words: Words = {};
export function setWords(next: Words | undefined) { words = next ?? {}; }

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
/** "New lead" → "New customer" while a pack renames leads; unchanged otherwise. */
export function w(text: string): string {
  if (!words.Lead && !words.Leads) return text;
  const one = words.Lead ?? "Lead", many = words.Leads ?? `${one}s`;
  return text.replace(/\b(Leads|Lead|leads|lead)\b/g, (m) => (m === "Leads" ? many : m === "Lead" ? one : m === "leads" ? lower(many) : lower(one)));
}
