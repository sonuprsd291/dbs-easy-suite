/**
 * The AI models the suite uses, set in Settings → AI: up to five, tried in order.
 * If one fails (no answer, quota used up, can't read the file…) the next is tried.
 * `aiGenerate` sends a prompt, optionally with images or PDFs, and returns the reply text.
 *
 * Model 1 is stored under ai.* (as before); fallbacks 2–5 under aifb.N.*, which the
 * general settings API neither shows nor writes, so their keys stay server-side.
 */
import { settings } from "@/lib/db";
import { AI_MAX_SLOTS, AI_PROVIDERS, aiProvider, type AiProvider } from "@/lib/ai-providers";
export { AI_PROVIDERS, type AiProvider };

export type AiFile = { mime: string; data: Buffer };
export type AiSlot = { provider: AiProvider; apiKey: string; model: string; baseUrl: string };

const pre = (n: number) => (n === 1 ? "ai." : `aifb.${n}.`);
function readSlot(n: number): AiSlot | null {
  const p = pre(n);
  const raw = settings.get(`${p}provider`);
  if (!raw && n > 1) return null;
  const info = aiProvider(raw || "gemini");
  return { provider: info.id, apiKey: settings.get(`${p}apiKey`) || "", model: settings.get(`${p}model`) || info.model, baseUrl: (settings.get(`${p}baseUrl`) || info.baseUrl || "").replace(/\/+$/, "") };
}
export const slotReady = (s: AiSlot) => { const i = aiProvider(s.provider); return !!s.model && (!i.needsKey || !!s.apiKey) && (!i.needsUrl || !!s.baseUrl); };

/** All models in order (slot numbers kept), configured or not. */
export function aiSlots(): (AiSlot & { slot: number })[] {
  const out: (AiSlot & { slot: number })[] = [];
  for (let n = 1; n <= AI_MAX_SLOTS; n++) { const s = readSlot(n); if (s) out.push({ ...s, slot: n }); }
  return out;
}
export const aiConfigured = () => aiSlots().some(slotReady);

/** Replace the list. Each entry says which saved slot it came from, so its key moves with it. */
export function saveAiSlots(list: { from: number | null; provider: string; model: string; baseUrl: string; apiKey?: string }[]) {
  const old = new Map(aiSlots().map((s) => [s.slot, s]));
  const rows = list.slice(0, AI_MAX_SLOTS);
  const set: Record<string, string> = {};
  const del: string[] = [];
  for (let n = 1; n <= AI_MAX_SLOTS; n++) {
    const p = pre(n), r = rows[n - 1];
    if (!r) { for (const k of ["provider", "apiKey", "model", "baseUrl"]) del.push(p + k); continue; }
    const info = aiProvider(r.provider);
    // A saved key moves with its model; switching provider drops it
    const prev = r.from != null ? old.get(r.from) : undefined;
    const key = r.apiKey?.trim() || (prev && prev.provider === info.id ? prev.apiKey : "");
    set[p + "provider"] = info.id;
    const vals: Record<string, string> = { apiKey: key, model: r.model.trim().slice(0, 120), baseUrl: info.needsUrl || info.id === "custom" ? r.baseUrl.trim().slice(0, 300) : "" };
    for (const [k, v] of Object.entries(vals)) { if (v) set[p + k] = v; else del.push(p + k); }
  }
  if (Object.keys(set).length) settings.setMany(set);
  for (const k of del) settings.delete(k);
}

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<Record<string, unknown>> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(90_000) });
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) {
    const e = j.error as { message?: string } | string | undefined;
    throw new Error((typeof e === "string" ? e : e?.message) || `The AI service answered ${r.status}`);
  }
  return j;
}

type Opts = { files?: AiFile[]; json?: boolean; maxTokens?: number };
async function callSlot(c: AiSlot, prompt: string, opts: Opts): Promise<string> {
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
  // OpenAI and OpenAI-compatible chat APIs (OpenRouter, Groq, Ollama, others)
  const base = c.provider === "openai" ? "https://api.openai.com/v1" : c.baseUrl;
  const content = [...files.map((f) => f.mime === "application/pdf"
    ? { type: "file", file: { filename: "document.pdf", file_data: `data:${f.mime};base64,${f.data.toString("base64")}` } }
    : { type: "image_url", image_url: { url: `data:${f.mime};base64,${f.data.toString("base64")}` } }), { type: "text", text: prompt }];
  const j = await post(`${base}/chat/completions`, c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {},
    { model: c.model, max_tokens: max, messages: [{ role: "user", content: files.length ? content : prompt }], ...(opts.json ? { response_format: { type: "json_object" } } : {}) });
  return ((j.choices as { message?: { content?: string } }[] | undefined)?.[0]?.message?.content) ?? "";
}

const label = (s: AiSlot) => `${aiProvider(s.provider).label} (${s.model})`;

/** Try each ready model in order until one answers. `only` tests a single slot. */
export async function aiGenerate(prompt: string, opts: Opts & { only?: number } = {}): Promise<string> {
  const slots = aiSlots().filter((s) => (opts.only ? s.slot === opts.only : true));
  const ready = slots.filter(slotReady);
  if (!ready.length) {
    const s = slots[0], i = s && aiProvider(s.provider);
    throw new Error(!opts.only || !s ? "Add an AI model in Settings → AI" : !s.model ? "Choose a model first" : i!.needsKey && !s.apiKey ? "Add the API key first" : "Add the address first");
  }
  const errors: string[] = [];
  for (const s of ready) {
    try {
      const out = await callSlot(s, prompt, opts);
      if (out.trim()) return out;
      errors.push(`${label(s)}: empty reply`);
    } catch (e) {
      const m = e instanceof Error ? (e.name === "TimeoutError" ? "no answer in 90 seconds" : e.cause instanceof Error ? e.cause.message : e.message) : "failed";
      errors.push(`${label(s)}: ${m}`);
      console.warn("[ai]", label(s), m);
    }
  }
  throw new Error(errors.join(" · "));
}
