/** What the AI is taught about the business in Settings → AI (client-safe list). */
export const KNOWLEDGE_FIELDS = [
  { id: "about", label: "About the business", hint: "What you do, since when, where you are, areas you serve, opening hours." },
  { id: "products", label: "Products, services and prices", hint: "What you sell, price ranges, minimum order, delivery time. Prices here can be told to customers." },
  { id: "customers", label: "Your customers", hint: "Who buys from you, why they choose you, what they usually worry about." },
  { id: "policies", label: "Policies", hint: "Payment terms, delivery, returns, warranty, discounts you allow." },
  { id: "faqs", label: "Common questions and answers", hint: "Q: Do you deliver to Pune? A: Yes, in 3 days." },
  { id: "style", label: "How we talk, and what never to say", hint: "Tone, language, words to use or avoid, promises never to make." },
] as const;
export type KnowledgeField = (typeof KNOWLEDGE_FIELDS)[number]["id"];
export type Knowledge = Record<KnowledgeField, string>;
/** Characters per box: enough for a page of notes, small enough to go along with every AI request. */
export const KNOWLEDGE_MAX = 2000;
export const emptyKnowledge = () => Object.fromEntries(KNOWLEDGE_FIELDS.map((f) => [f.id, ""])) as Knowledge;
