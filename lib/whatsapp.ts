import fs from "fs";
import path from "path";
import { autoAssign } from "./assign";
import { applyFieldRules } from "./field-rules";
import { isClosed, oneOpenLeadOn, openLeadForPhone } from "./one-open-lead";
import db, { getDb, UPLOAD_DIR, safeFileId, type Conversation, type FullLead } from "./db";
import { DEFAULT_COUNTRY_CODE, getWAConfig, META_GRAPH_VERSION } from "./config";
import { buildTemplateSend } from "./wa-templates";

const GRAPH = `${process.env.META_GRAPH_BASE || "https://graph.facebook.com"}/${META_GRAPH_VERSION}`;

/** Where a WhatsApp message's file lives on disk. */
export function waMediaPath(messageId: string): string {
  return path.join(UPLOAD_DIR, "wa", safeFileId(messageId));
}

/** Saves a file Meta is holding for us (its links expire in minutes, so this runs as soon as a message arrives). */
export async function downloadMedia(messageId: string): Promise<boolean> {
  const msg = db.message.findById(messageId);
  const { accessToken } = getWAConfig();
  if (!msg?.mediaId || !accessToken) { if (msg) db.message.setMedia(messageId, { state: "failed" }); return false; }
  try {
    const auth = { Authorization: `Bearer ${accessToken}` };
    const meta = await fetch(`${GRAPH}/${msg.mediaId}`, { headers: auth, signal: AbortSignal.timeout(20000) });
    if (!meta.ok) throw new Error(`media lookup ${meta.status}`);
    const info = (await meta.json()) as { url?: string; mime_type?: string; file_size?: number };
    if (!info.url) throw new Error("no media url");
    if ((info.file_size ?? 0) > 100 * 1024 * 1024) throw new Error("file too large");
    const file = await fetch(info.url, { headers: auth, signal: AbortSignal.timeout(60000) });
    if (!file.ok) throw new Error(`media download ${file.status}`);
    const buf = Buffer.from(await file.arrayBuffer());
    fs.mkdirSync(path.dirname(waMediaPath(messageId)), { recursive: true });
    fs.writeFileSync(waMediaPath(messageId), buf);
    db.message.setMedia(messageId, { state: "ready", mime: info.mime_type ?? msg.mediaMime, size: buf.length });
    return true;
  } catch (e) {
    console.warn("[whatsapp] media download failed:", e instanceof Error ? e.message : e);
    db.message.setMedia(messageId, { state: "failed" });
    return false;
  }
}

/** WhatsApp's own limits: documents up to 100 MB, video and audio 16 MB, photos 5 MB, stickers 500 KB. */
export const MAX_WA_FILE_BYTES = 100 * 1024 * 1024;
const MB = 1024 * 1024;

/**
 * Which WhatsApp message type a file can be sent as. Anything WhatsApp can't show inline
 * (a HEIC photo, a .mov video, a file over the inline limit) still goes, as a document.
 */
export function waKindForFile(mime: string, size: number): "image" | "video" | "audio" | "document" | "sticker" {
  const m = mime.toLowerCase().split(";")[0].trim();
  if (m === "image/webp" && size <= 500 * 1024) return "sticker";
  if ((m === "image/jpeg" || m === "image/png") && size <= 5 * MB) return "image";
  if ((m === "video/mp4" || m === "video/3gpp") && size <= 16 * MB) return "video";
  if (["audio/aac", "audio/mp4", "audio/mpeg", "audio/amr", "audio/ogg", "audio/x-m4a", "audio/m4a"].includes(m) && size <= 16 * MB) return "audio";
  return "document";
}

/** Uploads a file to WhatsApp and returns its media id. */
export async function uploadMedia(buf: Buffer, mime: string, filename: string): Promise<string> {
  const { phoneNumberId, accessToken } = getWAConfig();
  if (!phoneNumberId || !accessToken) throw new Error("WhatsApp is not configured. An admin can add it in Settings → WhatsApp.");
  const fd = new FormData();
  fd.append("messaging_product", "whatsapp");
  fd.append("type", mime);
  fd.append("file", new Blob([new Uint8Array(buf)], { type: mime }), filename);
  const res = await fetch(`${GRAPH}/${phoneNumberId}/media`, {
    method: "POST", headers: { Authorization: `Bearer ${accessToken}` }, body: fd, signal: AbortSignal.timeout(180000),
  });
  const data = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!res.ok || !data.id) throw new Error(data.error?.message ?? `WhatsApp upload failed (${res.status})`);
  return data.id;
}

export interface Referral { source_url?: string; source_id?: string; headline?: string; ctwa_clid?: string }

/**
 * Every new person who messages the business becomes a lead (and each of their
 * messages lands in that lead's WhatsApp tab). If a lead with the same phone
 * number already exists, the chat is linked to it instead of creating a duplicate.
 */
/** Details that stay true between visits. The device, the problem and the deal are new each time. */
function carryOver(lead: FullLead, previous: FullLead): FullLead {
  const keep: Record<string, string> = {};
  for (const k of ["email", "zip", "company"] as const) {
    const v = (previous as unknown as Record<string, unknown>)[k];
    if (typeof v === "string" && v.trim() && !(lead as unknown as Record<string, unknown>)[k]) keep[k] = v;
  }
  return Object.keys(keep).length ? db.lead.update(lead.id, keep as never) ?? lead : lead;
}

export function ensureLeadForConversation(
  conv: Conversation,
  opts: { name?: string | null; referral?: Referral | null; text?: string | null } = {}
): { lead: FullLead; created: boolean } | null {
  // One open lead per phone: a chat on a won or lost lead starts a fresh one ("returning customer")
  const oneOpen = oneOpenLeadOn();
  let previous: FullLead | null = null;
  if (conv.leadId) {
    const l = db.lead.findById(conv.leadId);
    if (l && !(oneOpen && isClosed(l))) return { lead: l, created: false };
    if (l) previous = l;
  }
  const existing = oneOpen ? openLeadForPhone(conv.phone) : db.lead.findByPhone(conv.phone);
  if (oneOpen && !previous) previous = db.lead.findDuplicates(conv.phone).find(isClosed) ?? null;
  if (existing) {
    db.conversation.linkLead(conv.id, existing.id);
    db.leadNote.add(existing.id, null, "WhatsApp chat linked to this lead", "system");
    return { lead: existing, created: false };
  }
  const stage = db.stage.first();
  if (!stage) return null;
  const ref = opts.referral;
  const created = db.lead.create({
    // A returning customer keeps the name we know them by (their WhatsApp profile name can be a business or a nickname)
    name: previous?.name || (opts.name ?? "").trim() || `+${conv.phone.replace(/\D/g, "")}`,
    phone: `+${conv.phone.replace(/\D/g, "")}`,
    source: "whatsapp",
    stageId: stage.id,
    formName: "WhatsApp",
    // "Hi, I saw your ad…" without Meta's ad details still counts as a paid ad lead
    ...(!ref && /\b(saw|seen|see) (your|the) (ad|advert|advertisement)\b|\bfrom your ad\b/i.test(opts.text ?? "") ? { utmSource: "meta", utmMedium: "paid-ad" } : {}),
    ...(ref ? {
      utmSource: "meta", utmMedium: "click-to-whatsapp",
      landingPage: ref.source_url ?? null,
      extra: JSON.stringify({ ctwa_clid: ref.ctwa_clid, ad_id: ref.source_id, ad_headline: ref.headline }),
    } : {}),
  });
  // A returning customer: keep what they told us last time (PIN, email, company), so the bot only asks about the new job
  const carried = previous ? carryOver(created, previous) : created;
  const lead = autoAssign(applyFieldRules(carried));
  db.conversation.linkLead(conv.id, lead.id);
  db.leadNote.add(lead.id, null, ref?.headline ? `Started a WhatsApp chat from the ad “${ref.headline}”` : "Started a WhatsApp chat", "system");
  if (previous) db.leadNote.add(lead.id, null, `Returning customer. Previous lead: ${previous.name} (${db.stage.findById(previous.stageId)?.name ?? "closed"})`, "system");
  return { lead, created: true };
}

/** A phone number as WhatsApp wants it: digits only, with the country code (a 10-digit local number gets the default one, 91). */
export function waNumber(phone: string): string {
  let d = phone.replace(/\D/g, "");
  if (!phone.trim().startsWith("+")) d = d.replace(/^0+/, "");
  return d.length === 10 ? DEFAULT_COUNTRY_CODE + d : d;
}

/**
 * Send a plain WhatsApp text to a phone number (used by automations).
 * Meta only delivers free-form text within 24 hours of the person's last message to you;
 * outside that window use an approved template (pass `template`). Otherwise the API error is returned so it shows up in the automation log.
 */
export async function sendWhatsAppText(phone: string, text: string, template?: { name: string; language: string; params: string[]; document?: { buf: Buffer; name: string } }, leadId?: string, sentBy?: string): Promise<{ ok: true; waMessageId: string | null } | { ok: false; error: string; beforeMessageRequest: boolean }> {
  const { phoneNumberId, accessToken } = getWAConfig();
  if (!phoneNumberId || !accessToken) return { ok: false, error: "WhatsApp isn't connected yet. An admin can add it in Settings → WhatsApp.", beforeMessageRequest: true };
  const waId = waNumber(phone);
  if (waId.length < 8) return { ok: false, error: "No valid phone number", beforeMessageRequest: true };
  const conv = db.conversation.upsertByWaId({ waId, phone: waId });
  // Keep the chat attached to the lead it was sent for (or the lead with this number)
  if (!conv.leadId) {
    const lid = leadId ?? db.lead.findDuplicates(phone)[0]?.id;
    if (lid) db.conversation.linkLead(conv.id, lid);
  }
  let waMessageId: string | null = null;
  let error: string | null = null;
  let beforeMessageRequest = true;
  let shown = text;
  let media: { buf: Buffer; mime: string; name: string; kind: "image" | "video" | "document" } | null = null;
  try {
    let payload: Record<string, unknown>;
    if (template) {
      const b = await buildTemplateSend(template);
      shown = b.text; media = b.media;
      payload = { messaging_product: "whatsapp", recipient_type: "individual", to: waId, type: "template", template: {
        name: template.name, language: { code: template.language || "en" }, ...(b.components.length ? { components: b.components } : {}),
      } };
    } else {
      payload = { messaging_product: "whatsapp", recipient_type: "individual", to: waId, type: "text", text: { body: text } };
    }
    beforeMessageRequest = false;
    const res = await fetch(`${GRAPH}/${phoneNumberId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) error = data?.error?.message ?? `WhatsApp error ${res.status}`;
    else waMessageId = data?.messages?.[0]?.id ?? null;
  } catch (e) {
    error = e instanceof Error && e.message ? e.message : "Could not reach WhatsApp";
  }
  const msg = db.message.create({
    conversationId: conv.id, waMessageId, direction: "outbound", type: media?.kind ?? "text", body: shown, status: error ? "failed" : "sent", sentBy: sentBy ?? null,
    ...(media ? { mediaMime: media.mime, mediaName: media.name, mediaSize: media.buf.length, mediaState: "ready" as const } : {}),
  });
  if (media) { fs.mkdirSync(path.dirname(waMediaPath(msg.id)), { recursive: true }); fs.writeFileSync(waMediaPath(msg.id), media.buf); }
  return error ? { ok: false, error, beforeMessageRequest } : { ok: true, waMessageId };
}

/** True while the customer wrote to us in the last 24 hours (free-form messages and files are allowed). */
export function replyWindowOpen(phone: string): boolean {
  const conv = db.conversation.findByWaId(waNumber(phone));
  if (!conv) return false;
  const last = getDb().prepare("SELECT MAX(createdAt) AS t FROM Message WHERE conversationId = ? AND direction = 'inbound' AND COALESCE(sentBy, '') <> 'held'").get(conv.id) as { t: string | null } | undefined;
  return !!last?.t && Date.now() - Date.parse(last.t) < 23.5 * 3600e3;
}

/** A PDF (or other file) as a normal WhatsApp message, with a caption. Only works inside the 24-hour reply window. */
export async function sendWhatsAppDocument(phone: string, caption: string, doc: { buf: Buffer; name: string; mime?: string }, leadId?: string, sentBy?: string): Promise<{ ok: true; waMessageId: string | null } | { ok: false; error: string }> {
  const waId = waNumber(phone);
  if (waId.length < 8) return { ok: false, error: "No valid phone number" };
  const conv = db.conversation.upsertByWaId({ waId, phone: waId });
  if (!conv.leadId && leadId) db.conversation.linkLead(conv.id, leadId);
  const mime = doc.mime ?? "application/pdf";
  let waMessageId: string | null = null, error: string | null = null;
  try {
    const id = await uploadMedia(doc.buf, mime, doc.name);
    const r = await waPost({ to: waId, type: "document", document: { id, filename: doc.name, caption: caption.slice(0, 1000) } });
    if (r.ok) waMessageId = r.id; else error = r.error;
  } catch (e) { error = e instanceof Error && e.message ? e.message : "Could not reach WhatsApp"; }
  const msg = db.message.create({
    conversationId: conv.id, waMessageId, direction: "outbound", type: "document", body: caption, status: error ? "failed" : "sent", sentBy: sentBy ?? null,
    mediaMime: mime, mediaName: doc.name, mediaSize: doc.buf.length, mediaState: "ready",
  });
  fs.mkdirSync(path.dirname(waMediaPath(msg.id)), { recursive: true }); fs.writeFileSync(waMediaPath(msg.id), doc.buf);
  return error ? { ok: false, error } : { ok: true, waMessageId };
}

/** POST a raw message payload to the Cloud API. Returns the new message id. */
export async function waPost(payload: Record<string, unknown>): Promise<{ ok: true; id: string | null } | { ok: false; error: string }> {
  const { phoneNumberId, accessToken } = getWAConfig();
  if (!phoneNumberId || !accessToken) return { ok: false, error: "WhatsApp isn't connected yet. An admin can add it in Settings → WhatsApp." };
  try {
    const res = await fetch(`${GRAPH}/${phoneNumberId}/messages`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...payload }), signal: AbortSignal.timeout(30000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error?.message ?? `WhatsApp error ${res.status}` };
    return { ok: true, id: data?.messages?.[0]?.id ?? null };
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.message ? e.message : "Could not reach WhatsApp" };
  }
}
