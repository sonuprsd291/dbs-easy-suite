import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canSeeConversation } from "@/lib/access";

/** GET ?q= → { ids }: the chats this person can see where a message or a voice note's words contain the text. */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
  if (q.length < 3) return NextResponse.json({ ids: [] });
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const hit = new Set(db.query<{ id: string }>("SELECT DISTINCT conversationId AS id FROM Message WHERE body LIKE ? ESCAPE '\\' OR transcript LIKE ? ESCAPE '\\'", like, like).map((r) => r.id));
  return NextResponse.json({ ids: hit.size ? db.conversation.listForInbox().filter((c) => hit.has(c.id) && canSeeConversation(auth.user, c)).map((c) => c.id) : [] });
}
