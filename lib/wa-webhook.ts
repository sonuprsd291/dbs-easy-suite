/**
 * WhatsApp Cloud API webhook payloads → inbox. Used by the direct webhook (app/api/whatsapp/webhook)
 * and by events relayed from the DBS connect service (app/api/meta/relay).
 */
import db from "@/lib/db";
import { downloadMedia, ensureLeadForConversation, waNumber } from "@/lib/whatsapp";
import { autoVoiceOn, transcribeMessage } from "@/lib/voice-text";
import { runAutoReplies } from "@/lib/wa-auto";
import { onCharge, onReply, onStatus } from "@/lib/broadcast";
import { sequenceReply } from "@/lib/wa-sequences";
import { setConsent } from "@/lib/wa-consent";
import { handleEchoes, handleHistory, handleStateSync, parseContent, type WAContact, type WAMessage, type WAStatus } from "@/lib/wa-sync";
import { fireConversions } from "@/lib/conversions";
import { leadAudience, notify } from "@/lib/notifications";
import { emailTeam } from "@/lib/notify";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function processWhatsAppPayload(body: any): Promise<void> {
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
      // Someone used WhatsApp's own "Stop" (or "Resume") for offers from this business
      for (const p of (value.user_preferences ?? []) as { wa_id?: string; category?: string; value?: string }[]) {
        if (p.wa_id && p.category === "marketing_messages" && (p.value === "stop" || p.value === "resume")) setConsent(p.wa_id, p.value === "stop" ? "out" : "in", { source: "whatsapp" });
      }
      const messages: WAMessage[] = value.messages ?? [];
      const contacts: WAContact[] = value.contacts ?? [];
      const statuses: WAStatus[] = value.statuses ?? [];

      for (const msg of messages) {
        try { await handleInbound(msg, contacts.find((c) => c.wa_id === msg.from)); }
        catch (e) { console.error("WA inbound message error:", e); }
      }

      // delivered / read / failed updates for messages we sent
      for (const s of statuses) {
        if (s.id && s.status) {
          const why = s.status === "failed" ? (s as { errors?: WAError[] }).errors?.[0] : undefined;
          db.message.updateStatusByWaId(s.id, s.status, why ? failReason(why) : null); try { onStatus(s.id, s.status, why ? failReason(why) : null, why?.code); if (s.pricing) onCharge(s.id, s.pricing); } catch { /* not a broadcast */ }
          // Billing: tell the sender when an invoice message wasn't delivered
          if (s.status === "failed") { void import("@/lib/invoice-send").then((m) => m.invoiceWaStatus(s.id, s.status, why ? failReason(why) : undefined)).catch(() => {}); }
        }
      }
    }
  }
}

type WAError = { code?: number; title?: string; message?: string; error_data?: { details?: string } };
/** Meta's reason a message wasn't delivered, in words the team can act on. */
const FAIL_HINT: Record<number, string> = {
  131026: "WhatsApp couldn't deliver it (the number may not be on WhatsApp, or their app needs updating)",
  131047: "More than 24 hours since they last wrote: send a template instead",
  131049: "Meta held it back to protect the customer from too many business messages. Try again later",
  131050: "They've stopped marketing messages from you",
  131051: "WhatsApp doesn't support this kind of message",
  131030: "This number isn't on the test list while the Meta app is unpublished",
  131031: "Your WhatsApp Business account is locked",
  131042: "Payment problem on your WhatsApp Business account",
  131056: "Too many messages to this person too quickly",
  130472: "Meta held it back (the customer is in a WhatsApp test group)",
  130429: "Sending too fast for your WhatsApp limits",
  132000: "The template's fields don't match", 132001: "The template doesn't exist or isn't approved", 132015: "The template was paused", 132016: "The template was disabled",
  470: "More than 24 hours since they last wrote: send a template instead",
};
function failReason(e: WAError): string {
  const hint = e.code ? FAIL_HINT[e.code] : undefined;
  const meta = e.error_data?.details || e.message || e.title || "";
  return [hint ?? meta, e.code ? `(${e.code})` : ""].filter(Boolean).join(" ") || "WhatsApp didn't say why";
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

  const { type, text, mediaId, mediaMime, mediaName } = parseContent(msg);
  // What the customer actually typed: a message WhatsApp held back isn't an answer to the bot's question
  const said = ["unsupported", "request_welcome", "system"].includes(msg.type) ? null : text;
  // Before the broadcast's own count, which is how a second tap on the same button is told apart
  if (!["system", "request_welcome"].includes(msg.type)) try { sequenceReply(waId, msg.context?.id, msg.type === "button" ? text : null); } catch (e) { console.warn("[wa-sequences]", e); }
  if (!["system", "request_welcome"].includes(msg.type)) void import("@/lib/marketing/journeys").then((j) => j.repliedOn("whatsapp", waId)).catch((e) => console.warn("[journeys]", e));
  try { onReply(waId, msg.context?.id, msg.type === "button" ? text : null); } catch { /* broadcasts not set up */ }

  const saved = db.message.create({
    conversationId: conv.id, waMessageId: msg.id, direction: "inbound", type, body: text,
    mediaId, mediaMime, mediaName, mediaState: mediaId ? "pending" : null, status: "delivered",
    replyToWaId: msg.context?.id ?? null,
    // A message WhatsApp held back (or a system notice) doesn't open the 24-hour reply window
    sentBy: ["unsupported", "system"].includes(msg.type) ? "held" : null,
  });

  // Someone on your own team messaging the business number: keep the chat, but it's not a lead
  if (staffPhone(waId)) { if (mediaId) downloadMedia(saved.id).catch(() => {}); return; }

  // The person becomes a lead (or is matched to the lead they already are)
  const result = ensureLeadForConversation(conv, { name, referral: msg.referral, text: said });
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
  runAutoReplies(conv, { text: said, name: result?.lead.name ?? name, leadId: result?.lead.id ?? null, firstMessage: firstMessage || !!result?.created, heldBack: msg.type === "unsupported" }).catch(() => {});

  // Save the file in the background; Meta's download link only lives a few minutes. Voice notes then become text, when switched on
  if (mediaId) downloadMedia(saved.id).then((ok) => (ok && type === "audio" && autoVoiceOn() ? transcribeMessage(saved.id) : null)).catch(() => {});
}
