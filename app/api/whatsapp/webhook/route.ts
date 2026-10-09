import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";

// Verify token for webhook setup
const VERIFY_TOKEN = process.env.WA_VERIFY_TOKEN ?? "smb_crm_verify";

// GET – Meta webhook verification challenge
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === VERIFY_TOKEN) {
    return new Response(challenge ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

// POST – Incoming messages from Meta
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const entry = body?.entry?.[0];
    const changes = entry?.changes?.[0];
    const value = changes?.value;

    if (!value) return NextResponse.json({ ok: true });

    const messages: WAMessage[] = value.messages ?? [];
    const contacts: WAContact[] = value.contacts ?? [];
    const statuses: WAStatus[] = value.statuses ?? [];

    // Process incoming messages
    for (const msg of messages) {
      const contact = contacts.find((c) => c.wa_id === msg.from);
      const waId = msg.from; // phone number id of sender
      const phone = msg.from;
      const name = contact?.profile?.name ?? null;

      // Upsert conversation
      const conv = db.conversation.upsertByWaId({ waId, phone, name });

      // Dedup by waMessageId
      if (db.message.existsByWaId(msg.id)) continue;

      let body: string | null = null;
      let type = "text";
      let mediaUrl: string | null = null;

      if (msg.type === "text") {
        body = msg.text?.body ?? null;
        type = "text";
      } else if (msg.type === "image" || msg.type === "document" || msg.type === "audio" || msg.type === "video") {
        type = msg.type;
        body = msg.caption ?? null;
        // mediaUrl would be fetched from WA API using msg[msg.type].id
        mediaUrl = null;
      } else if (msg.type === "interactive") {
        body = msg.interactive?.button_reply?.title ?? msg.interactive?.list_reply?.title ?? null;
        type = "text";
      }

      db.message.create({
        conversationId: conv.id,
        waMessageId: msg.id,
        direction: "inbound",
        type,
        body,
        mediaUrl,
        status: "delivered",
      });
    }

    // Process status updates (delivered/read)
    for (const status of statuses) {
      if (status.status === "read" || status.status === "delivered") {
        // Update message status in DB
        const dbInstance = (db as any);
        // We'd update message status here if needed
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("WA webhook error:", err);
    return NextResponse.json({ ok: true }); // always 200 to Meta
  }
}

// ----- Types -----
interface WAMessage {
  id: string;
  from: string;
  type: string;
  timestamp: string;
  text?: { body: string };
  image?: { id: string; mime_type: string; caption?: string };
  document?: { id: string; filename?: string; caption?: string };
  audio?: { id: string };
  video?: { id: string; caption?: string };
  interactive?: {
    button_reply?: { id: string; title: string };
    list_reply?: { id: string; title: string };
  };
  caption?: string;
}

interface WAContact {
  wa_id: string;
  profile: { name: string };
}

interface WAStatus {
  id: string;
  recipient_id: string;
  status: "sent" | "delivered" | "read" | "failed";
  timestamp: string;
}
