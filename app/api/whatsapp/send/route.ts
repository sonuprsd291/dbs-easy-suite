import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";

const WA_API_URL = "https://graph.facebook.com/v19.0";
const WA_PHONE_ID = process.env.WA_PHONE_NUMBER_ID ?? "";
const WA_TOKEN = process.env.WA_ACCESS_TOKEN ?? "";

export async function POST(req: NextRequest) {
  const { conversationId, text } = await req.json();

  const conv = db.conversation.findById(conversationId);
  if (!conv) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  }

  let waMessageId: string | null = null;

  // Send via WhatsApp Cloud API if credentials are set
  if (WA_PHONE_ID && WA_TOKEN) {
    try {
      const res = await fetch(`${WA_API_URL}/${WA_PHONE_ID}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${WA_TOKEN}`,
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: conv.phone,
          type: "text",
          text: { body: text },
        }),
      });
      const data = await res.json();
      waMessageId = data?.messages?.[0]?.id ?? null;
    } catch (err) {
      console.error("WA send error:", err);
    }
  }

  const msg = db.message.create({
    conversationId,
    waMessageId,
    direction: "outbound",
    type: "text",
    body: text,
    status: "sent",
  });

  return NextResponse.json(msg, { status: 201 });
}
