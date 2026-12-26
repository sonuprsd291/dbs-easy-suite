/**
 * Business knowledge (Settings → AI): what an admin has taught the AI about this business. It goes along with the AI
 * features that write to customers, judge leads or plan work. Kept outside the general settings API's prefixes.
 */
import { query, settings } from "@/lib/db";
import { KNOWLEDGE_FIELDS, KNOWLEDGE_MAX, emptyKnowledge, type Knowledge } from "@/lib/ai-knowledge-fields";
import { items } from "@/lib/inventory-db";
import { getSeller } from "@/lib/invoice-db";
import { listBranches } from "@/lib/branches";

const KEY = "aiknow.business";

/** Only the known boxes, as trimmed text. */
export function cleanKnowledge(v: unknown): Knowledge {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const out = emptyKnowledge();
  for (const f of KNOWLEDGE_FIELDS) if (typeof o[f.id] === "string") out[f.id] = (o[f.id] as string).trim();
  return out;
}
export function getKnowledge(): Knowledge {
  try { return cleanKnowledge(JSON.parse(settings.get(KEY) ?? "{}")); } catch { return emptyKnowledge(); }
}
/** Saves it, or returns what's wrong (nothing is cut silently). */
export function saveKnowledge(k: Knowledge): string | null {
  const long = KNOWLEDGE_FIELDS.find((f) => k[f.id].length > KNOWLEDGE_MAX);
  if (long) return `"${long.label}" is too long. Keep it under ${KNOWLEDGE_MAX} characters.`;
  if (KNOWLEDGE_FIELDS.some((f) => k[f.id])) settings.set(KEY, JSON.stringify(k)); else settings.delete(KEY);
  return null;
}

const sections = (k: Knowledge) => KNOWLEDGE_FIELDS.filter((f) => k[f.id]).map((f) => `${f.label}:\n${k[f.id]}`).join("\n\n");

/** The knowledge as a block to put before a task, or "" when nothing has been taught. */
export function aboutBusiness(): string {
  const text = sections(getKnowledge());
  return text ? `What the owner has told you about this business. Treat it as given facts you may rely on, use only what's relevant, and follow its rules on tone and what not to say:
<business>
${text}
</business>

` : "";
}

/** Phone numbers, long ids and emails taken out: learning needs how we answer, not who asked. */
export const withoutContacts = (s: string) => s.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]").replace(/\+?\d(?:[\s-]?\d){7,}/g, "[number]");

/** What the app already knows: business details, branches, the item list (never cost prices) and how the team answers on chat. */
export function ownData(): string {
  const s = getSeller();
  const details = [s.name && `Name: ${s.name}`, s.address && `Address: ${s.address}`, s.phone && `Phone: ${s.phone}`, s.email && `Email: ${s.email}`].filter(Boolean).join("\n");
  const branches = listBranches().map((b) => `- ${b.name}${b.details.address ? `: ${b.details.address}` : ""}`).slice(0, 20).join("\n");
  const goods = items.list({ all: true }).slice(0, 100).map((i) => `- ${i.name}${i.category ? ` [${i.category}]` : ""}${i.rate ? `: ₹${i.rate / 100}${i.unit ? ` per ${i.unit}` : ""} before GST` : ""}${i.description ? ` — ${i.description.slice(0, 100)}` : ""}`).join("\n").slice(0, 5000);
  // Replies typed by people (not automatic ones), each with the customer message before it
  const chats = query<{ q: string | null; a: string }>(
    `SELECT m.body a, (SELECT p.body FROM Message p WHERE p.conversationId = m.conversationId AND p.direction = 'inbound' AND p.createdAt <= m.createdAt
       AND COALESCE(p.sentBy, '') <> 'held' ORDER BY p.createdAt DESC LIMIT 1) q
     FROM Message m WHERE m.direction = 'outbound' AND m.type = 'text' AND length(m.body) >= 25 AND m.sentBy IN (SELECT id FROM User) ORDER BY m.createdAt DESC LIMIT 60`)
    .map((r) => withoutContacts(`${r.q ? `Customer: ${r.q.slice(0, 200)}\n` : ""}Us: ${r.a.slice(0, 300)}`)).join("\n\n").slice(0, 7000);
  return [details && `Business details:\n${details}`, branches && `Branches:\n${branches}`, goods && `Items we sell:\n${goods}`, chats && `Recent chat replies by our team:\n${chats}`].filter(Boolean).join("\n\n");
}
