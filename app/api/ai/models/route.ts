import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { aiSlots } from "@/lib/ai";
import { aiProvider } from "@/lib/ai-providers";
import { providerModels } from "@/lib/ai-models";

/** POST { provider, apiKey?, baseUrl?, slot? } — the provider's models this app can use. A blank key uses the one saved on that slot. */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  const info = aiProvider(String(b.provider ?? ""));
  const saved = aiSlots().find((s) => s.slot === Number(b.slot) && s.provider === info.id);
  const key = String(b.apiKey ?? "").trim() || saved?.apiKey || "";
  const baseUrl = String(b.baseUrl ?? "").trim() || saved?.baseUrl || info.baseUrl || "";
  if (info.needsKey && !key && info.id !== "openrouter") return NextResponse.json({ error: "Add the API key first" }, { status: 400 });
  if (info.needsUrl && !baseUrl) return NextResponse.json({ error: "Add the address first" }, { status: 400 });
  try {
    return NextResponse.json({ models: await providerModels(info.id, key, baseUrl) });
  } catch (e) {
    const m = e instanceof Error ? (e.name === "TimeoutError" ? "No answer from the provider" : e.cause instanceof Error ? e.cause.message : e.message) : "Couldn't list models";
    return NextResponse.json({ error: m }, { status: 502 });
  }
}
