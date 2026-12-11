import { NextRequest, NextResponse } from "next/server";
import { messages, threads } from "@/lib/email-db";
import { trimQuotedText } from "@/lib/email-trim";
import { canSeeThread, notFound, requireEmail } from "@/lib/email-api";
import { aiConfigured, aiError, aiLimited, aiText } from "@/lib/ai-assist";

/** POST { hint? } → { text }: a draft reply to this email conversation (no signature; the mailbox adds it). Nothing is sent. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = requireEmail(req);
  if ("error" in g) return g.error;
  const t = threads.get((await params).id);
  if (!canSeeThread(g.user, t)) return notFound();
  if (!aiConfigured()) return NextResponse.json({ error: "Add an AI model in Settings → AI" }, { status: 400 });
  if (aiLimited(g.user.id)) return NextResponse.json({ error: "That's a lot of AI requests. Wait a few minutes." }, { status: 429 });
  const b = await req.json().catch(() => ({}));
  const hint = typeof b.hint === "string" ? b.hint.trim().slice(0, 500) : "";
  const mail = messages.ofThread(t!.id).slice(-8).map((m) =>
    `${m.kind === "note" ? "[Internal note]" : m.direction === "inbound" ? `From ${m.fromName || m.fromAddr}` : "From us"} (${m.createdAt.slice(0, 10)}):\n${trimQuotedText(m.text).text.trim().slice(0, 2500)}`).join("\n\n---\n\n");
  if (!mail.trim()) return NextResponse.json({ error: "Nothing to reply to yet" }, { status: 400 });
  try {
    const text = await aiText(`Write a reply email to the latest message in this conversation, from our side. Professional, warm and to the point, in the language they wrote in. Start with a greeting using their first name if known. Don't add a signature (it's added automatically). Don't promise prices, dates or facts that aren't in the conversation; say you'll check instead.${hint ? `\nWhat the reply should say: ${hint}` : ""}`,
      `Subject: ${t!.subject}\n\n${mail}`, 1200);
    return NextResponse.json({ text });
  } catch (e) {
    return NextResponse.json({ error: aiError(e) }, { status: 502 });
  }
}
