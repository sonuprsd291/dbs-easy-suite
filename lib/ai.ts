/**
 * One AI model for the whole suite, set in Settings → AI (provider, key, model).
 * `aiGenerate` sends a prompt, optionally with images or PDFs, and returns the reply text.
 */
import { settings } from "@/lib/db";
import { AI_PROVIDERS, type AiProvider } from "@/lib/ai-providers";
export { AI_PROVIDERS, type AiProvider };

export type AiFile = { mime: string; data: Buffer };

export function aiConfig() {
  const provider = (settings.get("ai.provider") || "gemini") as AiProvider;
  const def = AI_PROVIDERS.find((p) => p.id === provider) ?? AI_PROVIDERS[0];
  return { provider, apiKey: settings.get("ai.apiKey") || "", model: settings.get("ai.model") || def.model, baseUrl: (settings.get("ai.baseUrl") || "").replace(/\/+$/, "") };
}
export const aiConfigured = () => { const c = aiConfig(); return c.provider === "custom" ? !!c.baseUrl && !!c.model : !!c.apiKey; };

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<Record<string, unknown>> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(90_000) });
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) {
    const e = j.error as { message?: string } | string | undefined;
    throw new Error((typeof e === "string" ? e : e?.message) || `The AI service answered ${r.status}`);
  }
  return j;
}

export async function aiGenerate(prompt: string, opts: { files?: AiFile[]; json?: boolean; maxTokens?: number } = {}): Promise<string> {
  const c = aiConfig();
  if (!aiConfigured()) throw new Error("Add an AI key in Settings → AI");
  const files = opts.files ?? [];
  const max = opts.maxTokens ?? 4096;
  if (c.provider === "gemini") {
    const parts = [...files.map((f) => ({ inline_data: { mime_type: f.mime, data: f.data.toString("base64") } })), { text: prompt }];
    const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(c.model)}:generateContent`, { "x-goog-api-key": c.apiKey },
      { contents: [{ role: "user", parts }], generationConfig: { maxOutputTokens: max, ...(opts.json ? { responseMimeType: "application/json" } : {}) } });
    const cand = (j.candidates as { content?: { parts?: { text?: string }[] } }[] | undefined)?.[0];
    return (cand?.content?.parts ?? []).map((p) => p.text ?? "").join("");
  }
  if (c.provider === "anthropic") {
    const content = [...files.map((f) => f.mime === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: f.mime, data: f.data.toString("base64") } }
      : { type: "image", source: { type: "base64", media_type: f.mime, data: f.data.toString("base64") } }), { type: "text", text: prompt }];
    const j = await post("https://api.anthropic.com/v1/messages", { "x-api-key": c.apiKey, "anthropic-version": "2023-06-01" },
      { model: c.model, max_tokens: max, messages: [{ role: "user", content }] });
    return ((j.content as { type: string; text?: string }[] | undefined) ?? []).filter((b) => b.type === "text").map((b) => b.text).join("");
  }
  // OpenAI and OpenAI-compatible chat APIs
  const base = c.provider === "openai" ? "https://api.openai.com/v1" : c.baseUrl;
  const content = [...files.map((f) => f.mime === "application/pdf"
    ? { type: "file", file: { filename: "document.pdf", file_data: `data:${f.mime};base64,${f.data.toString("base64")}` } }
    : { type: "image_url", image_url: { url: `data:${f.mime};base64,${f.data.toString("base64")}` } }), { type: "text", text: prompt }];
  const j = await post(`${base}/chat/completions`, c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {},
    { model: c.model, max_tokens: max, messages: [{ role: "user", content: files.length ? content : prompt }], ...(opts.json ? { response_format: { type: "json_object" } } : {}) });
  return ((j.choices as { message?: { content?: string } }[] | undefined)?.[0]?.message?.content) ?? "";
}
