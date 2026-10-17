import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import db from "@/lib/db";
import { getWAConfig } from "@/lib/config";
import { downloadMedia, ensureLeadForConversation, type Referral } from "@/lib/whatsapp";
import { fireConversions } from "@/lib/conversions";
import { leadAudience, notify } from "@/lib/notifications";
import { emailTeam } from "@/lib/notify";

// GET – Meta webhook verification challenge
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  const { verifyToken } = getWAConfig();
  if (mode === "subscribe" && verifyToken && token === verifyToken) {
    return new Response(challenge ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

// POST – Incoming messages from Meta
export async function POST(req: NextRequest) {
  // Verify Meta's signature when an App Secret is configured
  const raw = await req.text();
  const { appSecret } = getWAConfig();
  if (!appSecret) {
    // Without the App Secret anyone could forge messages, so refuse until it's saved
    console.warn("[whatsapp] Webhook ignored: add the App Secret in Settings → WhatsApp so Meta's signature can be verified.");
    return new Response("App Secret not configured", { status: 401 });
  }
  {
    const sig = req.headers.get("x-hub-signature-256") ?? "";
    const expected = "sha256=" + crypto.createHmac("sha256", appSecret).update(raw).digest("hex");
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return new Response("Invalid signature", { status: 401 });
    }
  }

  try {
    const body = JSON.parse(raw);
    // Meta can batch several entries / changes into one call
    for (const entry of body?.entry ?? []) {
      for (const change of entry?.changes ?? []) {
        const value = change?.value;
        if (!value) continue;
        const messages: WAMessage[] = value.messages ?? [];
        const contacts: WAContact[] = value.contacts ?? [];
        const statuses: WAStatus[] = value.statuses ?? [];

        for (const msg of messages) {
          try { await handleInbound(msg, contacts.find((c) => c.wa_id === msg.from)); }
          catch (e) { console.error("WA inbound message error:", e); }
        }

        // delivered / read / failed updates for messages we sent
        for (const s of statuses) {
          if (s.id && s.status) db.message.updateStatusByWaId(s.id, s.status);
        }
      }
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("WA webhook error:", err);
    return NextResponse.json({ ok: true }); // always 200 to Meta
  }
}

async function handleInbound(msg: WAMessage, contact?: WAContact) {
  if (db.message.existsByWaId(msg.id)) return; // Meta retries
  if (msg.type === "reaction") return; // an emoji on an earlier message, not a new message

  const waId = msg.from;
  const name = contact?.profile?.name ?? null;
  const conv = db.conversation.upsertByWaId({ waId, phone: waId, name });

  let type = msg.type;
  let text: string | null = null;
  let mediaId: string | null = null;
  let mediaMime: string | null = null;
  let mediaName: string | null = null;

  switch (msg.type) {
    case "text":
      text = msg.text?.body ?? null;
      break;
    case "image": case "video": case "audio": case "document": case "sticker": {
      const m = msg[msg.type];
      mediaId = m?.id ?? null;
      mediaMime = m?.mime_type ?? null;
      mediaName = (msg.type === "document" ? msg.document?.filename : null) ?? null;
      text = m?.caption ?? null;
      break;
    }
    case "location": {
      const l = msg.location;
      const maps = l ? `https://maps.google.com/?q=${l.latitude},${l.longitude}` : "";
      text = [l?.name, l?.address, maps].filter(Boolean).join("\n") || null;
      break;
    }
    case "contacts":
      text = (msg.contacts ?? []).map((c) => [c.name?.formatted_name, c.phones?.[0]?.phone].filter(Boolean).join(" · ")).join("\n") || null;
      break;
    case "button":
      text = msg.button?.text ?? null; type = "text";
      break;
    case "interactive":
      text = msg.interactive?.button_reply?.title ?? msg.interactive?.list_reply?.title ?? null; type = "text";
      break;
    default:
      text = "This message type isn't supported yet. Open WhatsApp to view it."; type = "text";
  }

  const saved = db.message.create({
    conversationId: conv.id, waMessageId: msg.id, direction: "inbound", type, body: text,
    mediaId, mediaMime, mediaName, mediaState: mediaId ? "pending" : null, status: "delivered",
    replyToWaId: msg.context?.id ?? null,
  });

  // The person becomes a lead (or is matched to the lead they already are)
  const result = ensureLeadForConversation(conv, { name, referral: msg.referral });
  const who = result?.lead.name ?? name ?? `+${waId}`;
  const preview = text || ({ image: "📷 Photo", video: "🎥 Video", audio: "🎤 Voice message", document: "📄 Document", sticker: "Sticker" } as Record<string, string>)[type] || "New message";
  if (result?.created) {
    fireConversions(result.lead).catch((e) => console.warn("[conversions]", e));
    notify(leadAudience(result.lead), { kind: "lead", title: "New WhatsApp lead", body: `${who}: ${preview}`.slice(0, 140), url: `/leads/${result.lead.id}` });
    emailTeam("lead", { subject: `New WhatsApp lead: ${who}`, lines: [`New WhatsApp lead: ${who}`, `Phone: +${waId}`, `Message: ${preview}`], path: `/leads/${result.lead.id}` });
  } else {
    notify(result ? leadAudience(result.lead) : leadAudience({}), { kind: "message", title: who, body: preview.slice(0, 140), url: "/inbox", group: `chat:${conv.id}` });
    emailTeam("message", { subject: `WhatsApp message from ${who}`, lines: [`${who} (+${waId}) wrote:`, preview], path: "/inbox", throttleKey: conv.id });
  }

  // Save the file in the background; Meta's download link only lives a few minutes
  if (mediaId) downloadMedia(saved.id).catch(() => {});
}

// ----- Types -----
interface WAMedia { id: string; mime_type?: string; caption?: string; filename?: string }
interface WAMessage {
  id: string;
  from: string;
  type: string;
  timestamp: string;
  context?: { id?: string };
  text?: { body: string };
  image?: WAMedia;
  video?: WAMedia;
  audio?: WAMedia;
  sticker?: WAMedia;
  document?: WAMedia;
  location?: { latitude: number; longitude: number; name?: string; address?: string };
  contacts?: { name?: { formatted_name?: string }; phones?: { phone?: string }[] }[];
  button?: { text?: string };
  interactive?: {
    button_reply?: { id: string; title: string };
    list_reply?: { id: string; title: string };
  };
  referral?: Referral;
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
