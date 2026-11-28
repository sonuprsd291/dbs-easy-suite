import { acceptsIncoming } from "@/lib/licence";
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import db from "@/lib/db";
import { getWAConfig } from "@/lib/config";
import { downloadMedia, ensureLeadForConversation, waNumber } from "@/lib/whatsapp";
import { runAutoReplies } from "@/lib/wa-auto";
import { onReply, onStatus } from "@/lib/broadcast";
import { handleEchoes, handleHistory, handleStateSync, parseContent, type WAContact, type WAMessage, type WAStatus } from "@/lib/wa-sync";
import { fireConversions } from "@/lib/conversions";
import { leadAudience, notify } from "@/lib/notifications";
import { emailTeam } from "@/lib/notify";

// GET – Meta webhook verification challenge
export async function GET(req: NextRequest) {
  if (!acceptsIncoming("crm")) return new Response("Not found", { status: 404 });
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
  if (!acceptsIncoming("crm")) return new Response("Not found", { status: 404 });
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
        // Coexistence: the WhatsApp Business app on the phone shares its history and the messages sent from it
        try {
          if (change.field === "history") { handleHistory(value); continue; }
          if (change.field === "smb_message_echoes") { handleEchoes(value); continue; }
          if (change.field === "smb_app_state_sync") { handleStateSync(value); continue; }
        } catch (e) { console.error(`WA ${change.field} error:`, e); continue; }
        const messages: WAMessage[] = value.messages ?? [];
        const contacts: WAContact[] = value.contacts ?? [];
        const statuses: WAStatus[] = value.statuses ?? [];

        for (const msg of messages) {
          try { await handleInbound(msg, contacts.find((c) => c.wa_id === msg.from)); }
          catch (e) { console.error("WA inbound message error:", e); }
        }

        // delivered / read / failed updates for messages we sent
        for (const s of statuses) {
          if (s.id && s.status) { db.message.updateStatusByWaId(s.id, s.status); try { onStatus(s.id, s.status); } catch { /* not a broadcast */ } }
        }
      }
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("WA webhook error:", err);
    return NextResponse.json({ ok: true }); // always 200 to Meta
  }
}

/** True when this WhatsApp number belongs to an active team member (their phone in Team). */
function staffPhone(waId: string) {
  return db.user.findAll().some((u) => u.active && u.phone && waNumber(u.phone) === waId);
}

async function handleInbound(msg: WAMessage, contact?: WAContact) {
  if (db.message.existsByWaId(msg.id)) return; // Meta retries
  // An emoji on an earlier message: show it on that message (an empty emoji removes it)
  if (msg.type === "reaction") {
    const r = (msg as unknown as { reaction?: { message_id?: string; emoji?: string } }).reaction;
    const target = r?.message_id ? db.message.findByWaId(r.message_id) : null;
    if (target) db.message.setReaction(target.id, r?.emoji || null, true);
    return;
  }

  const waId = msg.from;
  const name = contact?.profile?.name ?? null;
  const conv = db.conversation.upsertByWaId({ waId, phone: waId, name });
  const firstMessage = !db.query<{ x: number }>("SELECT 1 AS x FROM Message WHERE conversationId = ? AND direction = 'inbound' LIMIT 1", conv.id)[0];
  try { onReply(waId); } catch { /* broadcasts not set up */ }

  const { type, text, mediaId, mediaMime, mediaName } = parseContent(msg);

  const saved = db.message.create({
    conversationId: conv.id, waMessageId: msg.id, direction: "inbound", type, body: text,
    mediaId, mediaMime, mediaName, mediaState: mediaId ? "pending" : null, status: "delivered",
    replyToWaId: msg.context?.id ?? null,
  });

  // Someone on your own team messaging the business number: keep the chat, but it's not a lead
  if (staffPhone(waId)) { if (mediaId) downloadMedia(saved.id).catch(() => {}); return; }

  // The person becomes a lead (or is matched to the lead they already are)
  const result = ensureLeadForConversation(conv, { name, referral: msg.referral, text });
  const who = result?.lead.name ?? name ?? `+${waId}`;
  const preview = text || ({ image: "📷 Photo", video: "🎥 Video", audio: "🎤 Voice message", document: "📄 Document", sticker: "Sticker" } as Record<string, string>)[type] || "New message";
  if (result?.created) {
    fireConversions(result.lead).catch((e) => console.warn("[conversions]", e));
    notify(leadAudience(result.lead), { kind: "lead", title: "New WhatsApp lead", body: `${who}: ${preview}`.slice(0, 140), url: `/crm/leads/${result.lead.id}` });
    emailTeam("lead", { subject: `New WhatsApp lead: ${who}`, lines: [`New WhatsApp lead: ${who}`, `Phone: +${waId}`, `Message: ${preview}`], path: `/crm/leads/${result.lead.id}` });
  } else {
    notify(result ? leadAudience(result.lead) : leadAudience({}), { kind: "message", title: who, body: preview.slice(0, 140), url: "/crm/inbox", group: `chat:${conv.id}` });
    emailTeam("message", { subject: `WhatsApp message from ${who}`, lines: [`${who} (+${waId}) wrote:`, preview], path: "/crm/inbox", throttleKey: conv.id });
  }

  // STOP/START, keyword replies, welcome, then the out-of-hours reply: at most one
  runAutoReplies(conv, { text, name: result?.lead.name ?? name, leadId: result?.lead.id ?? null, firstMessage }).catch(() => {});

  // Save the file in the background; Meta's download link only lives a few minutes
  if (mediaId) downloadMedia(saved.id).catch(() => {});
}
