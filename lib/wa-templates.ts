import { getWAConfig, META_GRAPH_VERSION } from "./config";

const GRAPH = `https://graph.facebook.com/${META_GRAPH_VERSION}`;

export type WaTemplate = { id: string; name: string; language: string; status: string; category: string; body: string; vars: number };

const varCount = (body: string) => Math.max(0, ...[...body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])));

function cfg() {
  const { wabaId, accessToken } = getWAConfig();
  if (!wabaId || !accessToken) throw new Error("Add your WhatsApp Business Account ID and access token in Settings → WhatsApp first.");
  return { wabaId, accessToken };
}

async function call(url: string, init: RequestInit) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.error_user_msg || data?.error?.message || `WhatsApp error ${res.status}`);
  return data;
}

export async function listWaTemplates(): Promise<WaTemplate[]> {
  const { wabaId, accessToken } = cfg();
  const data = await call(`${GRAPH}/${wabaId}/message_templates?fields=name,language,status,category,components&limit=100`, { headers: { Authorization: `Bearer ${accessToken}` } });
  return (data.data ?? []).map((t: { id: string; name: string; language: string; status: string; category: string; components?: { type: string; text?: string }[] }) => {
    const body = t.components?.find((c) => c.type === "BODY")?.text ?? "";
    return { id: t.id, name: t.name, language: t.language, status: t.status, category: t.category, body, vars: varCount(body) };
  });
}

export async function createWaTemplate(i: { name: string; language: string; category: "MARKETING" | "UTILITY"; body: string; examples: string[] }) {
  const { wabaId, accessToken } = cfg();
  const vars = varCount(i.body);
  const body: Record<string, unknown> = { type: "BODY", text: i.body };
  if (vars) body.example = { body_text: [Array.from({ length: vars }, (_, k) => i.examples[k] || "Example")] };
  return call(`${GRAPH}/${wabaId}/message_templates`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ name: i.name, language: i.language, category: i.category, components: [body] }),
  }) as Promise<{ id: string; status: string }>;
}
