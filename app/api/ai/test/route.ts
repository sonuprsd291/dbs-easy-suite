import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { aiGenerate } from "@/lib/ai";

/** POST /api/ai/test — send a one-line prompt with the saved AI settings. */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  try {
    const reply = await aiGenerate("Reply with just the word OK.", { maxTokens: 50 });
    return NextResponse.json({ ok: true, reply: reply.trim().slice(0, 200) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "The AI service didn't answer" }, { status: 400 });
  }
}
