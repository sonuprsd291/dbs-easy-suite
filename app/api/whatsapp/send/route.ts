import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getWAConfig, META_GRAPH_VERSION } from "@/lib/config";

const WA_API_URL = `https://graph.facebook.com/${META_GRAPH_VERSION}`;

export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;

  const { conversationId, text } = await req.json().catch(() => ({}));
  if (typeof text !== "string" || !text.trim()) {
    return NextResponse.json({ error: "Message is empty" }, { status: 400 });
  }
  const conv = db.conversation.findById(conversationId);
  if (!conv) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });

  const { phoneNumberId, accessToken } = getWAConfig();
  let waMessageId: string | null = null;
  let status = "sent";
  let error: string | null = null;

  if (phoneNumberId && accessToken) {
    try {
      const res = await fetch(`${WA_API_URL}/${phoneNumberId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: conv.phone,
          type: "text",
          text: { body: text },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        status = "failed";
        error = data?.error?.message ?? `WhatsApp API error ${res.status}`;
        console.error("[wa send]", error);
      } else {
        waMessageId = data?.messages?.[0]?.id ?? null;
      }
    } catch (err) {
      status = "failed";
      error = "Could not reach WhatsApp";
      console.error("[wa send]", err);
    }
  } else {
    status = "failed";
    error = "WhatsApp is not configured. An admin can add it in Settings → WhatsApp.";
  }

  const msg = db.message.create({ conversationId, waMessageId, direction: "outbound", type: "text", body: text, status });
  return NextResponse.json({ ...msg, error }, { status: error ? 502 : 201 });
}
