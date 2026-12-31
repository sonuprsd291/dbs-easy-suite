import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { canSeeConversation, visibleLead } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { setConsent } from "@/lib/wa-consent";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const limitParam = Number(new URL(req.url).searchParams.get("limit"));
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 1000) : undefined;
  const conv = db.conversation.findById(id, limit);
  if (!conv || !canSeeConversation(auth.user, conv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  // Polling passes peek=1 so a chat marked unread stays unread until it is opened again
  if (new URL(req.url).searchParams.get("peek") !== "1") { db.conversation.markRead(id); db.notification.markGroupRead(auth.user.id, `chat:${id}`); }
  return NextResponse.json(conv);
}

// PATCH to link a lead or update name
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const body = await req.json();
  const cur = db.conversation.findById(id);
  if (!cur || !canSeeConversation(auth.user, cur)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (body.leadId) {
    if (!visibleLead(auth.user, String(body.leadId))) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    db.conversation.linkLead(id, body.leadId);
  }
  if (body.status === "open" || body.status === "closed") db.conversation.setStatus(id, body.status);
  if (typeof body.optedOut === "boolean") setConsent(cur.waId, body.optedOut ? "out" : "in", { source: "chat", userId: auth.user.id });
  if (typeof body.unread === "boolean") { db.conversation.setUnread(id, body.unread); if (!body.unread) db.notification.markGroupRead(auth.user.id, `chat:${id}`); }
  const conv = db.conversation.findById(id);
  return NextResponse.json(conv);
}

/** Admins only: delete the chat and its messages from the CRM. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (auth.user.role !== "admin") return NextResponse.json({ error: "Only an admin can delete a chat" }, { status: 403 });
  const { id } = await params;
  const cur = db.conversation.findById(id, 1);
  if (!cur) return NextResponse.json({ error: "Not found" }, { status: 404 });
  db.conversation.delete(id);
  audit(auth.user.id, "conversation.delete", cur.name || cur.phone);
  return NextResponse.json({ ok: true });
}
