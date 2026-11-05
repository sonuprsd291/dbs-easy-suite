import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import db from "@/lib/db";
import { canSeeConversation } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { waMediaPath } from "@/lib/whatsapp";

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
