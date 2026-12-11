import { NextRequest, NextResponse, connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { aiSlots, saveAiSlots } from "@/lib/ai";

/** GET: the AI models in order (keys never sent). PUT { slots }: replace the list. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ slots: aiSlots().map(({ apiKey, ...s }) => ({ ...s, hasKey: !!apiKey })) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  if (!Array.isArray(body.slots)) return NextResponse.json({ error: "Nothing to save" }, { status: 400 });
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  saveAiSlots((body.slots as Record<string, unknown>[]).map((r) => ({ from: typeof r.from === "number" ? r.from : null, provider: s(r.provider), model: s(r.model), baseUrl: s(r.baseUrl), apiKey: s(r.apiKey) })));
  audit(auth.user.id, "settings.update", "AI models");
  return GET(req);
}
