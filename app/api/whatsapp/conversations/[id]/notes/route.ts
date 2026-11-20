import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { canSeeConversation } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { notify } from "@/lib/notifications";

/** A private note in a chat: the team sees it, the customer never does. "@Name" notifies that teammate. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const conv = db.conversation.findById(id, 1);
  if (!conv || !canSeeConversation(auth.user, conv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const text = typeof body.text === "string" ? body.text.trim().slice(0, 4000) : "";
  if (!text) return NextResponse.json({ error: "The note is empty" }, { status: 400 });
  const note = db.message.addNote(id, auth.user.id, text);
  const who = conv.lead?.name ?? conv.name ?? `+${conv.phone}`;
  const mentioned = db.user.findAll().filter((u) => u.active && u.id !== auth.user.id && canSeeConversation(u, conv) && new RegExp(`@${u.name.split(" ")[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text));
  if (mentioned.length) notify(mentioned.map((u) => u.id), { kind: "message", title: `${auth.user.name} mentioned you`, body: `${who}: ${text}`.slice(0, 140), url: "/crm/inbox" }, auth.user.id);
  return NextResponse.json(note, { status: 201 });
}
