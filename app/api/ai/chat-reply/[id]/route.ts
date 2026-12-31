import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canSeeConversation } from "@/lib/access";
import { aiConfigured, aiError, aiJson, aiLimited } from "@/lib/ai-assist";
import { aboutBusiness } from "@/lib/ai-knowledge";
import { chatLines, leadContext } from "@/lib/ai-context";

/** POST (a WhatsApp or social chat id) → { replies: string[] }: three replies to the customer's last message. Nothing is sent. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const conv = db.conversation.findById(id, 40);
  if (!conv || !canSeeConversation(auth.user, conv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!aiConfigured()) return NextResponse.json({ error: "Add an AI model in Settings → AI" }, { status: 400 });
  if (aiLimited(auth.user.id)) return NextResponse.json({ error: "That's a lot of AI requests. Wait a few minutes." }, { status: 429 });
  const chat = chatLines(conv.messages, 30);
  if (!chat) return NextResponse.json({ error: "No messages to reply to yet" }, { status: 400 });
  try {
    const r = await aiJson<{ replies?: unknown }>(
      `${aboutBusiness()}You answer customers on WhatsApp for this business. Suggest 3 different short replies to the customer's latest message: one answering directly, one asking a helpful question, one moving towards a sale or visit. Same language and style as the customer (English, Hindi or Hinglish). Never invent prices, stock or dates that aren't in the data or the business facts; ask or offer to check instead. Don't ask for what they already told us in the form, and never mention our notes or remarks about them.
Reply as {"replies": ["...", "...", "..."]}`,
      `${conv.lead ? `${leadContext(conv.lead.id)}\n\n` : ""}Chat (oldest first):\n${chat}`, undefined, 700);
    const replies = Array.isArray(r?.replies) ? r!.replies.filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, 3) : [];
    if (!replies.length) return NextResponse.json({ error: "The AI couldn't suggest a reply. Try again." }, { status: 502 });
    return NextResponse.json({ replies });
  } catch (e) {
    return NextResponse.json({ error: aiError(e) }, { status: 502 });
  }
}
