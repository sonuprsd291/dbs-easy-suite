/** AI providers for Settings → AI (client-safe list). */
export type AiProvider = "gemini" | "anthropic" | "openai" | "custom";
export const AI_PROVIDERS: { id: AiProvider; label: string; model: string; site: string; hint: string }[] = [
  { id: "gemini", label: "Google Gemini", model: "gemini-3.5-flash-lite", site: "https://aistudio.google.com/apikey", hint: "Free key from Google AI Studio. On the free tier Google may use what you send to improve its products; a paid key doesn't." },
  { id: "anthropic", label: "Anthropic Claude", model: "claude-haiku-5-5", site: "https://console.anthropic.com/settings/keys", hint: "Paid key from the Anthropic Console." },
  { id: "openai", label: "OpenAI", model: "gpt-4.1-mini", site: "https://platform.openai.com/api-keys", hint: "Paid key from the OpenAI platform." },
  { id: "custom", label: "Other (OpenAI-compatible)", model: "", site: "", hint: "Any service with an OpenAI-style chat API, such as OpenRouter, Groq or a local Ollama. Give its base URL, e.g. https://openrouter.ai/api/v1" },
];
