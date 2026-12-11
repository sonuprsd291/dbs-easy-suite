import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import db from "@/lib/db";
import { canSeeConversation, visibleLead } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { getWAConfig, META_GRAPH_VERSION } from "@/lib/config";
import { fillBusiness } from "@/lib/wa-tokens";
import { buildTemplateSend } from "@/lib/wa-templates";
import { waNumber } from "@/lib/broadcast";
import { MAX_WA_FILE_BYTES, uploadMedia, waKindForFile, waMediaPath } from "@/lib/whatsapp";
import { CHANNEL_LABEL, channelOf, sendDm } from "@/lib/social";

const WA_API_URL = `${process.env.META_GRAPH_BASE || "https://graph.facebook.com"}/${META_GRAPH_VERSION}`;

/**
 * Send a WhatsApp message.
 *  - JSON:  { conversationId, text }
 *  - multipart/form-data: conversationId, file, caption?  (image, video, audio or any document)
 */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;

  let conversationId: string | undefined;
  let text = "";
  let file: File | null = null;
  let replyToWaId: string | null = null;
  let template: { name: string; language: string; params: string[] } | null = null;
  let card: ReturnType<typeof db.lead.findById> = null;
  let place: { latitude: number; longitude: number; name: string; address: string } | null = null;
  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    conversationId = form?.get("conversationId")?.toString();
    text = form?.get("caption")?.toString() ?? "";
    replyToWaId = form?.get("replyToWaId")?.toString() || null;
    const f = form?.get("file");
    file = f && typeof f !== "string" ? f : null;
  } else {
    const body = await req.json().catch(() => ({}));
    conversationId = body.conversationId;
    text = typeof body.text === "string" ? body.text : "";
    replyToWaId = typeof body.replyToWaId === "string" && body.replyToWaId ? body.replyToWaId : null;
    const loc = body.location;
    if (loc && typeof loc === "object") {
      const lat = Number(loc.latitude), lng = Number(loc.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return NextResponse.json({ error: "That location isn't valid" }, { status: 400 });
      place = { latitude: lat, longitude: lng, name: String(loc.name ?? "").trim().slice(0, 200), address: String(loc.address ?? "").trim().slice(0, 300) };
    }
    if (typeof body.contactLeadId === "string" && body.contactLeadId) {
      card = visibleLead(auth.user, body.contactLeadId);
      if (!card?.phone) return NextResponse.json({ error: "That contact has no phone number" }, { status: 400 });
    }
    const t = body.template;
    if (t && typeof t.name === "string" && /^[a-z0-9_]{1,120}$/.test(t.name)) {
      template = {
        name: t.name, language: typeof t.language === "string" && t.language ? t.language.slice(0, 10) : "en",
        params: (Array.isArray(t.params) ? t.params : []).slice(0, 10).map((x: unknown) => String(x ?? "").slice(0, 300)),
      };
    }
  }

  if (template?.params.some((p) => !p.trim())) return NextResponse.json({ error: "Fill in every value in the template. A blank value would show as an empty gap on their phone." }, { status: 400 });
  if (!file && !template && !card && !place && !text.trim()) return NextResponse.json({ error: "Message is empty" }, { status: 400 });
  if (file && file.size > MAX_WA_FILE_BYTES) {
    return NextResponse.json({ error: `WhatsApp files can be up to ${MAX_WA_FILE_BYTES / 1024 / 1024} MB` }, { status: 413 });
  }
  const conv = conversationId ? db.conversation.findById(conversationId) : null;
  if (!conv || !conversationId || !canSeeConversation(auth.user, conv)) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  // {{business}} and {{branch}} in template values: the lead's branch name and the name it trades under
  if (template) {
    template = { ...template, params: fillBusiness(template.params, (conv.lead as { branchId?: string | null } | null)?.branchId) };
    if (template.params.some((p) => !p.trim())) return NextResponse.json({ error: "Fill in every value in the template. This lead has no branch for {{branch}}." }, { status: 400 });
  }

  // Instagram / Messenger chats: text replies through the Facebook Page
  const ch = channelOf(conv);
  if (ch !== "whatsapp") {
    if (file || template || card || place) return NextResponse.json({ error: `Only text replies can be sent on ${CHANNEL_LABEL[ch]} from here for now` }, { status: 400 });
    let mid: string | null = null, err: string | null = null;
    try { mid = (await sendDm(conv, text.trim())).mid; } catch (e) { err = e instanceof Error ? e.message : `Could not reach ${CHANNEL_LABEL[ch]}`; }
    const m = db.message.create({ conversationId, waMessageId: mid, direction: "outbound", type: "text", body: text.trim(), status: err ? "failed" : "sent", sentBy: auth.user.id });
    if (!err && conv.leadId) db.lead.markResponded(conv.leadId, auth.user.id);
    return NextResponse.json({ ...m, error: err }, { status: err ? 502 : 201 });
  }

  const { phoneNumberId, accessToken } = getWAConfig();
  let waMessageId: string | null = null;
  let status = "sent";
  let error: string | null = null;
  let kind: "text" | "image" | "video" | "audio" | "document" | "contacts" | "sticker" | "location" = "text";
  let tplMedia: { buf: Buffer; mime: string; name: string } | null = null;
  const buf = file ? Buffer.from(await file.arrayBuffer()) : null;
  const mime = file ? file.type || "application/octet-stream" : null;
  const fileName = file ? path.basename(file.name).slice(0, 200) || "file" : null;
  if (buf && mime) kind = waKindForFile(mime, buf.length);
  // WhatsApp doesn't allow a caption on voice notes and stickers
  if (kind === "audio" || kind === "sticker") text = "";

  if (!phoneNumberId || !accessToken) {
    status = "failed";
    error = "WhatsApp is not configured. An admin can add it in Settings → WhatsApp.";
  } else {
    try {
      const payload: Record<string, unknown> = {
        messaging_product: "whatsapp", recipient_type: "individual", to: conv.phone,
      };
      if (replyToWaId && !template) payload.context = { message_id: replyToWaId };
      if (template) {
        const built = await buildTemplateSend(template);
        payload.type = "template";
        payload.template = {
          name: template.name, language: { code: template.language },
          ...(built.components.length ? { components: built.components } : {}),
        };
        text = built.text;
        if (built.media) {
          kind = built.media.kind; tplMedia = built.media;
        }
      } else if (card) {
        // A contact card the customer can tap to save or message
        const digits = waNumber(card.phone) ?? (card.phone ?? "").replace(/\D/g, "");
        const [first, ...rest] = card.name.trim().split(/\s+/);
        payload.type = "contacts";
        payload.contacts = [{
          name: { formatted_name: card.name, first_name: first || card.name, ...(rest.length ? { last_name: rest.join(" ") } : {}) },
          phones: [{ phone: `+${digits}`, type: "CELL", wa_id: digits }],
          ...(card.email ? { emails: [{ email: card.email, type: "WORK" }] } : {}),
          ...(card.company ? { org: { company: card.company } } : {}),
        }];
        kind = "contacts";
        text = [card.name, card.phone, card.company, card.email].filter(Boolean).join("\n");
      } else if (place) {
        payload.type = "location";
        payload.location = { latitude: place.latitude, longitude: place.longitude, ...(place.name ? { name: place.name } : {}), ...(place.address ? { address: place.address } : {}) };
        kind = "location";
        text = [place.name, place.address, `https://maps.google.com/?q=${place.latitude},${place.longitude}`].filter(Boolean).join("\n");
      } else if (buf && mime && fileName) {
        const id = await uploadMedia(buf, mime, fileName);
        payload.type = kind;
        payload[kind] = {
          id,
          ...(text.trim() && kind !== "audio" ? { caption: text.trim() } : {}),
          ...(kind === "document" ? { filename: fileName } : {}),
        };
      } else {
        payload.type = "text";
        payload.text = { body: text };
      }
      const res = await fetch(`${WA_API_URL}/${phoneNumberId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30000),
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
      error = err instanceof Error && err.message ? err.message : "Could not reach WhatsApp";
      console.error("[wa send]", err);
    }
  }

  const msg = db.message.create({
    conversationId, waMessageId, direction: "outbound",
    type: kind, body: text.trim() || null, status, replyToWaId: template ? null : replyToWaId, sentBy: auth.user.id,
    ...(buf ? { mediaMime: mime, mediaName: fileName, mediaSize: buf.length, mediaState: "ready" as const }
      : tplMedia ? { mediaMime: tplMedia.mime, mediaName: tplMedia.name, mediaSize: tplMedia.buf.length, mediaState: "ready" as const } : {}),
  });
  const keep = buf ?? tplMedia?.buf;
  if (keep) {
    fs.mkdirSync(path.dirname(waMediaPath(msg.id)), { recursive: true });
    fs.writeFileSync(waMediaPath(msg.id), keep);
  }
  if (!error && conv.leadId) db.lead.markResponded(conv.leadId, auth.user.id);
  return NextResponse.json({ ...msg, error }, { status: error ? 502 : 201 });
}
