import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { visibleLead } from "@/lib/access";
import { aiConfigured, aiError, aiJson, aiLimited } from "@/lib/ai-assist";
import { leadContext } from "@/lib/ai-context";

/** POST → { summary, nextStep, message }: where this lead stands, what to do next, and a WhatsApp message to send. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!visibleLead(auth.user, id)) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  if (!aiConfigured()) return NextResponse.json({ error: "Add an AI model in Settings → AI" }, { status: 400 });
  if (aiLimited(auth.user.id)) return NextResponse.json({ error: "That's a lot of AI requests. Wait a few minutes." }, { status: 429 });
  try {
    const r = await aiJson<{ summary?: string; nextStep?: string; message?: string }>(
      `You are a sales assistant. From this lead's details, chat and activity, reply as
{"summary": "2-3 short sentences: who they are, what they want, where things stand", "nextStep": "the single most useful next action for the salesperson, one sentence", "message": "a short, friendly WhatsApp follow-up to send the customer now, in the language the customer uses (English, Hindi or Hinglish)"}
Only use facts in the data. If there's little data, say so briefly.`, leadContext(id), undefined, 900);
    if (!r?.summary) return NextResponse.json({ error: "The AI couldn't read this lead. Try again." }, { status: 502 });
    return NextResponse.json({ summary: String(r.summary), nextStep: String(r.nextStep ?? ""), message: String(r.message ?? "") });
  } catch (e) {
    return NextResponse.json({ error: aiError(e) }, { status: 502 });
  }
}
