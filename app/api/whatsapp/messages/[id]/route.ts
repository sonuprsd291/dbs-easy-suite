import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import db from "@/lib/db";
import { canSeeConversation } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { waMediaPath, waPost } from "@/lib/whatsapp";

/** Delete a message from the CRM. WhatsApp can't recall it from the customer's phone. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const msg = db.message.findById(id);
  const conv = msg ? db.conversation.findById(msg.conversationId, 1) : null;
  if (!msg || !conv || !canSeeConversation(auth.user, conv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  db.message.delete(id);
  try { fs.rmSync(waMediaPath(id), { force: true }); } catch {}
  return NextResponse.json({ ok: true });
}

/** React to a customer's message with an emoji ({ reaction: "👍" }), or remove it ({ reaction: "" }). */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const msg = db.message.findById(id);
  const conv = msg ? db.conversation.findById(msg.conversationId, 1) : null;
  if (!msg || !conv || !canSeeConversation(auth.user, conv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const emoji = typeof body.reaction === "string" ? [...body.reaction].slice(0, 4).join("") : "";
  if (!msg.waMessageId) return NextResponse.json({ error: "This message can't take a reaction" }, { status: 400 });
  if (conv.channel && conv.channel !== "whatsapp") return NextResponse.json({ error: "Reactions can only be sent on WhatsApp from here" }, { status: 400 });
  const r = await waPost({ to: conv.phone, type: "reaction", reaction: { message_id: msg.waMessageId, emoji } });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 502 });
  db.message.setReaction(id, emoji || null);
  return NextResponse.json({ ok: true, reaction: emoji || null });
}
