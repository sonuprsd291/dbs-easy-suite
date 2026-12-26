import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canSeeConversation } from "@/lib/access";
import { aiCanHear } from "@/lib/ai";
import { aiLimited } from "@/lib/ai-assist";
import { transcribeMessage } from "@/lib/voice-text";

/** POST (a voice note's message id) → { text }: its words, kept on the message for next time. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const m = db.message.findById((await params).id);
  const conv = m ? db.conversation.findById(m.conversationId, 1) : null;
  if (!m || m.type !== "audio" || !conv || !canSeeConversation(auth.user, conv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (m.transcript) return NextResponse.json({ text: m.transcript });
  if (!aiCanHear()) return NextResponse.json({ error: "Voice notes need a Gemini, Groq or OpenAI model in Settings → AI" }, { status: 400 });
  if (aiLimited(auth.user.id)) return NextResponse.json({ error: "That's a lot of AI requests. Wait a few minutes." }, { status: 429 });
  try { return NextResponse.json({ text: await transcribeMessage(m.id) }); }
  catch (e) {
    const msg = e instanceof Error ? e.message : "";
    return NextResponse.json({ error: /^(The voice note|This recording)/.test(msg) ? msg : "Couldn't turn this voice note into text. Try again in a minute." }, { status: 502 });
  }
}
