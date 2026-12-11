import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { aiConfigured, aiError, aiLimited, aiWrite, WRITE_ACTIONS, type WriteAction } from "@/lib/ai-assist";

/** POST { text, action, purpose? } → { text }: rewrite what someone typed (improve, shorter, translate…). Any signed-in person. */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (!aiConfigured()) return NextResponse.json({ error: "Add an AI model in Settings → AI" }, { status: 400 });
  const b = await req.json().catch(() => ({}));
  const text = typeof b.text === "string" ? b.text.trim() : "";
  const action = (typeof b.action === "string" && b.action in WRITE_ACTIONS ? b.action : "improve") as WriteAction;
  if (text.length < 2) return NextResponse.json({ error: "Type something first" }, { status: 400 });
  if (text.length > 6000) return NextResponse.json({ error: "That's too long for a rewrite (6,000 characters at most)" }, { status: 400 });
  if (aiLimited(auth.user.id)) return NextResponse.json({ error: "That's a lot of AI requests. Wait a few minutes." }, { status: 429 });
  try {
    return NextResponse.json({ text: await aiWrite(text, action, typeof b.purpose === "string" ? b.purpose.slice(0, 120) : "") });
  } catch (e) {
    return NextResponse.json({ error: aiError(e) }, { status: 502 });
  }
}
