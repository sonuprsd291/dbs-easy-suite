/**
 * WhatsApp Business app coexistence: the same number runs on the phone and in the CRM.
 *  - `history`: the chat history the business chose to share, sent in chunks right after onboarding (only once)
 *  - `smb_message_echoes`: messages the team sends from the phone's WhatsApp Business app
 *  - `smb_app_state_sync`: the phone's contacts (names)
 * Synced messages keep their original time, never raise unread counts, never notify, and never create leads
 * (a chat is only linked to a lead that already has the same phone number).
 */
import db from "./db";
import type { Referral } from "./whatsapp";

interface WAMedia { id: string; mime_type?: string; caption?: string; filename?: string }
export interface WAMessage {
  to?: string;
  history_context?: { status?: string };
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
  contacts?: { name?: { formatted_name?: string }; phones?: { phone?: string }[]; emails?: { email?: string }[]; org?: { company?: string } }[];
  button?: { text?: string };
  interactive?: {
    type?: string;
    button_reply?: { id: string; title: string };
    list_reply?: { id: string; title: string; description?: string };
    nfm_reply?: { name?: string; body?: string; response_json?: string };
    call_permission_reply?: { response?: string };
  };
  order?: { catalog_id?: string; text?: string; product_items?: { product_retailer_id?: string; quantity?: number | string; item_price?: number | string; currency?: string }[] };
  system?: { body?: string; type?: string };
  errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[];
  /** What WhatsApp couldn't pass on (type "unsupported"): poll_creation, gif, pin, group_invite… */
  unsupported?: { type?: string };
  referral?: Referral;
}

export interface WAContact {
  wa_id: string;
  profile: { name: string };
}

export interface WAStatus {
  id: string;
  recipient_id: string;
  status: "sent" | "delivered" | "read" | "failed";
  timestamp: string;
  pricing?: { billable?: boolean; type?: string; category?: string };
}

/** What WhatsApp holds back from business apps, in words a teammate understands. */
const UNSUPPORTED: Record<string, string> = {
  poll_creation: "a poll", poll_update: "a poll vote", gif: "a GIF", group_invite: "a group invite link", pin: "a pinned message",
  keep_in_chat: "a kept disappearing message", link_preview: "a link preview", media_placeholder: "a photo or file that hasn't finished sending",
  hsm: "a template message", list: "a list", product: "a product", view_once: "a view-once photo or video", edit: "an edited message",
  image: "a photo", location: "a live location", interactive: "an interactive message", order: "an order", reaction: "a reaction", errors: "a message",
};
function unsupportedText(msg: WAMessage): string {
  const e = msg.errors?.[0];
  // 131060: the first messages to a number that was moved over from the WhatsApp Business app
  if (e?.code === 131060) return "⚠️ WhatsApp didn't pass this message on (it may have been sent before the number moved to the API). Ask them to send it again.";
  const what = UNSUPPORTED[msg.unsupported?.type ?? ""];
  return `⚠️ They sent ${what ?? "a kind of message"} that WhatsApp doesn't pass on to business apps. Ask them to send it as text, a photo or a voice note.`;
}

export function parseContent(msg: WAMessage): { type: string; text: string | null; mediaId: string | null; mediaMime: string | null; mediaName: string | null } {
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
    case "contacts": {
      const list = msg.contacts ?? [];
      // One contact: name, then its details on their own lines (same layout as cards we send). Several: "Name · phone" per line.
      text = list.length === 1
        ? [list[0].name?.formatted_name, ...(list[0].phones ?? []).map((p) => p.phone), list[0].org?.company, list[0].emails?.[0]?.email].filter(Boolean).join("\n") || null
        : list.map((c) => [c.name?.formatted_name, c.phones?.[0]?.phone].filter(Boolean).join(" · ")).join("\n") || null;
      break;
    }
    case "button":
      text = msg.button?.text ?? null; type = "text";
      break;
    case "interactive": {
      const i = msg.interactive;
      if (i?.nfm_reply) {
        // A WhatsApp Flow (form) they filled in: show the answers
        let answers = "";
        try { answers = Object.entries(JSON.parse(i.nfm_reply.response_json ?? "{}") as Record<string, unknown>).filter(([k]) => k !== "flow_token").map(([k, v]) => `${k.replace(/_/g, " ")}: ${Array.isArray(v) ? v.join(", ") : String(v)}`).join("\n"); } catch { /* not JSON */ }
        text = ["📝 Form submitted", answers || i.nfm_reply.body].filter(Boolean).join("\n");
      } else if (i?.call_permission_reply) {
        text = `📞 ${i.call_permission_reply.response === "accept" ? "Allowed WhatsApp calls from you" : "Didn't allow WhatsApp calls from you"}`;
      } else text = i?.button_reply?.title ?? (i?.list_reply ? [i.list_reply.title, i.list_reply.description].filter(Boolean).join(" · ") : null);
      type = "text";
      break;
    }
    case "order": {
      const items = msg.order?.product_items ?? [];
      const total = items.reduce((s, x) => s + Number(x.item_price || 0) * Number(x.quantity || 1), 0);
      text = ["🛒 Order", ...items.map((x) => `${x.quantity ?? 1} × ${x.product_retailer_id ?? "item"}${x.item_price ? ` @ ${x.item_price} ${x.currency ?? ""}`.trimEnd() : ""}`), total ? `Total: ${total} ${items[0]?.currency ?? ""}`.trimEnd() : "", msg.order?.text ?? ""].filter(Boolean).join("\n");
      type = "text";
      break;
    }
    case "system":
      text = `ℹ️ ${msg.system?.body ?? "The customer's WhatsApp details changed"}`; type = "text";
      break;
    case "request_welcome":
      text = "👋 Opened a chat with you"; type = "text";
      break;
    case "unsupported":
      text = unsupportedText(msg); type = "text";
      break;
    default:
      text = `They sent a kind of message (${msg.type}) WhatsApp doesn't pass on to business apps. Ask them to send it as text, a photo or a voice note.`; type = "text";
  }
  return { type, text, mediaId, mediaMime, mediaName };
}

const digits = (s: string | undefined | null) => (s ?? "").replace(/\D/g, "");
const iso = (ts: string | number | undefined): string | undefined => {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const d = new Date(n < 1e12 ? n * 1000 : n);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};
const STATUS: Record<string, string> = { sent: "sent", pending: "sent", delivered: "delivered", read: "read", played: "read", error: "failed", failed: "failed" };

/** Saves one synced message into the customer's chat; returns false if it was already there or can't be stored. */
function saveSynced(customer: string, fromBusiness: boolean, msg: WAMessage, status?: string): boolean {
  const waId = digits(customer);
  if (waId.length < 8 || !msg.id || db.message.existsByWaId(msg.id)) return false;
  const conv = db.conversation.upsertByWaId({ waId, phone: waId });
  if (!conv.leadId) {
    const lead = db.lead.findByPhone(conv.phone);
    if (lead) { db.conversation.linkLead(conv.id, lead.id); db.leadNote.add(lead.id, null, "WhatsApp chat linked to this lead", "system"); }
  }
  const c = parseContent(msg);
  if (msg.type === "reaction") return false;
  db.message.create({
    conversationId: conv.id, waMessageId: msg.id, direction: fromBusiness ? "outbound" : "inbound", type: c.type, body: c.text,
    mediaId: c.mediaId, mediaMime: c.mediaMime, mediaName: c.mediaName, mediaState: c.mediaId ? "pending" : null,
    status: STATUS[(status ?? "").toLowerCase()] ?? (fromBusiness ? "sent" : "delivered"),
    replyToWaId: msg.context?.id ?? null, createdAt: iso(msg.timestamp), quiet: true,
  });
  return true;
}

interface HistoryValue {
  metadata?: { display_phone_number?: string };
  history?: {
    metadata?: { phase?: number | string; chunk_order?: number; progress?: number | string };
    threads?: { id?: string; messages?: WAMessage[] }[];
    errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[];
  }[];
}

/** One call of the chat-history import. Progress is saved so Settings → WhatsApp can show how far it got. */
export function handleHistory(value: HistoryValue) {
  const own = digits(value.metadata?.display_phone_number);
  const prev = (k: string) => Number(db.settings.get(k) || 0) || 0;
  let saved = 0, chats = 0;
  const upd: Record<string, string> = { "wa.history.lastAt": new Date().toISOString() };

  for (const h of value.history ?? []) {
    if (h.errors?.length) {
      const e = h.errors[0];
      upd["wa.history.error"] = `${e.title ?? "History not shared"}: ${e.error_data?.details ?? e.message ?? ""}`.trim().slice(0, 300);
      continue;
    }
    if (h.metadata?.phase !== undefined) upd["wa.history.phase"] = String(h.metadata.phase);
    if (h.metadata?.progress !== undefined) upd["wa.history.progress"] = String(h.metadata.progress);
    for (const t of h.threads ?? []) {
      let any = false;
      for (const m of t.messages ?? []) {
        // sent by the business when "from" is our own number; otherwise it came from the customer
        const fromBusiness = !!own && digits(m.from) === own;
        const customer = t.id || (fromBusiness ? m.to : m.from) || "";
        try { if (saveSynced(customer, fromBusiness, m, m.history_context?.status)) { saved++; any = true; } }
        catch (e) { console.warn("[whatsapp history] message skipped:", e instanceof Error ? e.message : e); }
      }
      if (any) chats++;
    }
  }
  if (saved) { upd["wa.history.messages"] = String(prev("wa.history.messages") + saved); upd["wa.history.chats"] = String(prev("wa.history.chats") + chats); delete upd["wa.history.error"]; }
  db.settings.setMany(upd);
}

/** Messages the team sent from the WhatsApp Business app on the phone. */
export function handleEchoes(value: { message_echoes?: WAMessage[] }) {
  for (const m of value.message_echoes ?? []) saveSynced(m.to ?? "", true, m, "sent");
}

/** The phone's contact names: used to name chats that have no name yet. */
export function handleStateSync(value: { state_sync?: { type?: string; action?: string; contact?: { full_name?: string; first_name?: string; phone_number?: string } }[] }) {
  for (const s of value.state_sync ?? []) {
    if (s.type !== "contact" || s.action === "remove") continue;
    const name = (s.contact?.full_name || s.contact?.first_name || "").trim();
    const waId = digits(s.contact?.phone_number);
    if (!name || waId.length < 8) continue;
    const conv = db.conversation.findByWaId(waId);
    if (conv && !conv.name) db.conversation.upsertByWaId({ waId, phone: conv.phone, name });
  }
}

/**
 * Ask Meta to send the contacts (smb_app_state_sync) and then the chat history (history) of a number shared with the WhatsApp Business app.
 * Meta allows each request once per connection, within 24 hours of onboarding. Results arrive as webhooks.
 */
export async function requestWaSync(): Promise<{ ok: true; requestId?: string } | { ok: false; error: string }> {
  const { getWAConfig, META_GRAPH_VERSION } = await import("./config");
  const { phoneNumberId, accessToken } = getWAConfig();
  if (!phoneNumberId || !accessToken) return { ok: false, error: "Add your phone number ID and access token in Settings → WhatsApp first." };
  const post = async (sync_type: string) => {
    const res = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${phoneNumberId}/smb_app_data`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ messaging_product: "whatsapp", sync_type }), signal: AbortSignal.timeout(30000),
    });
    const d = (await res.json().catch(() => ({}))) as { request_id?: string; error?: { message?: string; error_user_msg?: string } };
    if (!res.ok) throw new Error(d.error?.error_user_msg || d.error?.message || `WhatsApp error ${res.status}`);
    return d.request_id;
  };
  try {
    try { await post("smb_app_state_sync"); } catch { /* contacts already synced or not allowed: still try the history */ }
    const requestId = await post("history");
    db.settings.set("wa.history.requestedAt", new Date().toISOString());
    db.settings.set("wa.history.error", "");
    return { ok: true, requestId };
  } catch (e) {
    return { ok: false, error: (e instanceof Error ? e.message : "Could not reach WhatsApp") + " If it's been more than 24 hours since the number was connected, disconnect it in the WhatsApp Business app (Settings → Account → Business Platform) and connect it again." };
  }
}
