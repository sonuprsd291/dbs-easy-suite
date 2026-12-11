/**
 * The models a provider offers, as they are today (asked from the provider, so retired or new
 * models show up right), kept to the ones this app can use — they must read bill photos — and
 * labelled with what they can do here.
 */
import { aiProvider, type AiModelInfo, type AiProvider } from "@/lib/ai-providers";

type Raw = { id: string; name?: string; reads: AiModelInfo["reads"]; free?: boolean };
const get = async (url: string, headers: Record<string, string> = {}, init: RequestInit = {}) => {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(15_000), ...init });
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) { const e = j.error as { message?: string } | string | undefined; throw new Error((typeof e === "string" ? e : e?.message) || `The provider answered ${r.status}`); }
  return j;
};
const ids = (j: Record<string, unknown>) => ((j.data as { id: string; display_name?: string }[] | undefined) ?? []).map((m) => ({ id: m.id, name: m.display_name }));

async function list(provider: AiProvider, key: string, base: string): Promise<Raw[]> {
  switch (provider) {
    case "gemini": {
      const j = await get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { "x-goog-api-key": key });
      return ((j.models as { name: string; displayName?: string; supportedGenerationMethods?: string[] }[] | undefined) ?? [])
        .filter((m) => m.supportedGenerationMethods?.includes("generateContent") && /^models\/gemini-/.test(m.name) && !/(embed|tts|image|live|audio|native|aqa|robotics|computer-use|exp)/.test(m.name))
        .map((m) => ({ id: m.name.replace(/^models\//, ""), name: m.displayName, reads: "photos+pdf" }));
    }
    case "anthropic":
      return ids(await get("https://api.anthropic.com/v1/models?limit=100", { "x-api-key": key, "anthropic-version": "2023-06-01" })).map((m) => ({ ...m, reads: "photos+pdf" }));
    case "openai":
      return ids(await get("https://api.openai.com/v1/models", { Authorization: `Bearer ${key}` }))
        .filter((m) => /^(gpt-4o|gpt-4\.1|gpt-5|o[134])/.test(m.id) && !/(audio|realtime|transcribe|tts|search|image|codex|instruct|chat-latest|deep-research)/.test(m.id))
        .map((m) => ({ ...m, reads: "photos+pdf" }));
    case "openrouter": {
      const j = await get("https://openrouter.ai/api/v1/models");
      type M = { id: string; name?: string; architecture?: { input_modalities?: string[]; output_modalities?: string[] }; pricing?: { prompt?: string; completion?: string } };
      return ((j.data as M[] | undefined) ?? []).filter((m) => m.architecture?.input_modalities?.includes("image") && (m.architecture.output_modalities ?? ["text"]).includes("text"))
        .map((m) => ({ id: m.id, name: m.name, reads: m.architecture?.input_modalities?.includes("file") ? "photos+pdf" : "photos", free: Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0 }));
    }
    case "groq":
      // Groq's list doesn't say which models see images: known vision names are marked, the rest shown as unsure
      return ids(await get("https://api.groq.com/openai/v1/models", { Authorization: `Bearer ${key}` }))
        .filter((m) => !/(whisper|tts|guard|embed|playai|orpheus|compound|prompt-guard|safeguard)/i.test(m.id))
        .map((m) => ({ ...m, reads: /(vision|scout|maverick|llama-4|-vl|vl-|llava|pixtral|gemma-3)/i.test(m.id) ? "photos" : "unknown" }));
    case "ollama": {
      const root = base.replace(/\/v1\/?$/, "");
      const j = await get(`${root}/api/tags`);
      const names = ((j.models as { name: string }[] | undefined) ?? []).map((m) => m.name).slice(0, 40);
      const out: Raw[] = [];
      for (const n of names) {
        const s = await get(`${root}/api/show`, { "Content-Type": "application/json" }, { method: "POST", body: JSON.stringify({ model: n }) }).catch(() => ({} as Record<string, unknown>));
        if ((s.capabilities as string[] | undefined)?.includes("vision")) out.push({ id: n, reads: "photos" });
      }
      return out;
    }
    default:
      return ids(await get(`${base}/models`, key ? { Authorization: `Bearer ${key}` } : {})).map((m) => ({ ...m, reads: "unknown" }));
  }
}

const FAST = /(lite|mini|nano|haiku|flash|scout|small|tiny|[^0-9][1-9]b\b|1[0-2]b\b)/i;
const STRONG = /(pro\b|-pro|opus|large|maverick|7\db\b|9\db\b|gpt-5(?!.*(mini|nano)))/i;

export async function providerModels(provider: AiProvider, key: string, baseUrl: string): Promise<AiModelInfo[]> {
  const info = aiProvider(provider);
  const raw = await list(info.id, key, (baseUrl || info.baseUrl || "").replace(/\/+$/, ""));
  const models = raw.map((m): AiModelInfo => {
    const speed = FAST.test(m.id) ? "Fast" : STRONG.test(m.id) ? "Most accurate" : "Balanced";
    const tier = info.id === "ollama" ? "Local" : m.free ? "Free" : info.id === "openrouter" ? "Paid" : info.tag === "Paid" ? "Paid" : info.tag === "Free tier" ? "Free tier" : "";
    const note = m.reads === "unknown" ? "Not sure it can read bills: test it with one."
      : m.reads === "photos" ? "Reads bill photos; PDFs pass to the next model in your list."
      : speed === "Most accurate" ? "For blurry photos or long bills. Slower and costs more."
      : speed === "Fast" ? "Good everyday choice for reading bills, photos and PDFs." : "Reads bill photos and PDFs.";
    const preview = /(preview|beta|alpha)/i.test(m.id);
    const recommended = m.reads !== "unknown" && !preview && (speed !== "Most accurate" || info.id === "ollama") && (info.id !== "openrouter" || m.reads === "photos+pdf");
    return { id: m.id, name: m.name || m.id, reads: m.reads, tier, speed, note, recommended, preview };
  });
  // Recommended first, then free, then newest-looking names first
  return models.sort((a, b) => Number(b.recommended) - Number(a.recommended) || Number(b.tier === "Free") - Number(a.tier === "Free") || b.id.localeCompare(a.id, "en", { numeric: true }));
}
