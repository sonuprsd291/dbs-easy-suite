import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { aiGenerate } from "@/lib/ai";

/** POST /api/ai/test { slot } — send a one-line prompt to one saved model (or the whole chain with no slot). */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const only = Number(body?.slot) || undefined;
  try {
    const reply = await aiGenerate("Reply with just the word OK.", { maxTokens: 50, only });
    return NextResponse.json({ ok: true, reply: reply.trim().slice(0, 200) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "The AI service didn't answer" }, { status: 400 });
  }
}
