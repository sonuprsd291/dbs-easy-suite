/** AI providers for Settings → AI (client-safe list). */
export type AiProvider = "gemini" | "anthropic" | "openai" | "openrouter" | "groq" | "ollama" | "custom";
export type AiProviderInfo = {
  id: AiProvider; label: string; tag: "Free" | "Free tier" | "Paid" | "Local" | "";
  model: string; modelHint?: string; baseUrl?: string; needsKey: boolean; needsUrl: boolean; site: string; hint: string;
};
export const AI_PROVIDERS: AiProviderInfo[] = [
  { id: "gemini", label: "Google Gemini", tag: "Free tier", model: "gemini-3.5-flash-lite", needsKey: true, needsUrl: false, site: "https://aistudio.google.com/apikey",
    hint: "Free key from Google AI Studio. On the free tier Google may use what you send to improve its products; a paid key doesn't." },
  { id: "openrouter", label: "OpenRouter", tag: "Free tier", model: "", modelHint: "e.g. a model ending in :free", baseUrl: "https://openrouter.ai/api/v1", needsKey: true, needsUrl: false, site: "https://openrouter.ai/keys",
    hint: "One key for many models, some free (their names end in :free). Pick one that reads images for bills." },
  { id: "groq", label: "Groq", tag: "Free tier", model: "", modelHint: "a vision model from Groq's list", baseUrl: "https://api.groq.com/openai/v1", needsKey: true, needsUrl: false, site: "https://console.groq.com/keys",
    hint: "Fast, with a free allowance. Reads photos but not PDFs." },
  { id: "ollama", label: "Local model (Ollama)", tag: "Local", model: "", modelHint: "e.g. a vision model you pulled", baseUrl: "http://localhost:11434/v1", needsKey: false, needsUrl: true, site: "https://ollama.com/search?c=vision",
    hint: "Runs on your own machine: free and private. Give the address where the server can reach Ollama (from Docker, often http://host.docker.internal:11434/v1). Reads photos, not PDFs." },
  { id: "anthropic", label: "Anthropic Claude", tag: "Paid", model: "claude-haiku-5-5", needsKey: true, needsUrl: false, site: "https://console.anthropic.com/settings/keys", hint: "Paid key from the Anthropic Console. Reads photos and PDFs." },
  { id: "openai", label: "OpenAI", tag: "Paid", model: "gpt-4.1-mini", needsKey: true, needsUrl: false, site: "https://platform.openai.com/api-keys", hint: "Paid key from the OpenAI platform." },
  { id: "custom", label: "Other (OpenAI-compatible)", tag: "", model: "", modelHint: "Model name", needsKey: false, needsUrl: true, site: "",
    hint: "Any service with an OpenAI-style chat API. Give its base URL, e.g. https://api.example.com/v1, and a key if it needs one." },
];
export const AI_MAX_SLOTS = 5;
/** A model as offered by its provider, with what it can do in this app. */
export type AiModelInfo = {
  id: string; name: string; reads: "photos+pdf" | "photos" | "unknown"; tier: "Free" | "Free tier" | "Paid" | "Local" | "";
  speed: "Fast" | "Balanced" | "Most accurate"; note: string; recommended: boolean; preview: boolean;
};
/** Providers whose key can also turn voice notes into text. */
export const HEARS: AiProvider[] = ["gemini", "groq", "openai"];
export const aiProvider = (id: string) => AI_PROVIDERS.find((p) => p.id === id) ?? AI_PROVIDERS[0];
