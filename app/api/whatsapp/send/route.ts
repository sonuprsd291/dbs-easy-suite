import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import db from "@/lib/db";
import { canSeeConversation } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { getWAConfig, META_GRAPH_VERSION } from "@/lib/config";
import { listWaTemplates } from "@/lib/wa-templates";
import { MAX_WA_FILE_BYTES, uploadMedia, waKindForFile, waMediaPath } from "@/lib/whatsapp";

const WA_API_URL = `https://graph.facebook.com/${META_GRAPH_VERSION}`;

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
    const t = body.template;
    if (t && typeof t.name === "string" && /^[a-z0-9_]{1,120}$/.test(t.name)) {
      template = {
        name: t.name, language: typeof t.language === "string" && t.language ? t.language.slice(0, 10) : "en",
        params: (Array.isArray(t.params) ? t.params : []).slice(0, 10).map((x: unknown) => String(x ?? "").slice(0, 300)),
      };
    }
  }

  if (!file && !template && !text.trim()) return NextResponse.json({ error: "Message is empty" }, { status: 400 });
  if (file && file.size > MAX_WA_FILE_BYTES) {
    return NextResponse.json({ error: `Files can be up to ${MAX_WA_FILE_BYTES / 1024 / 1024} MB` }, { status: 413 });
  }
  const conv = conversationId ? db.conversation.findById(conversationId) : null;
  if (!conv || !conversationId || !canSeeConversation(auth.user, conv)) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });

  const { phoneNumberId, accessToken } = getWAConfig();
  let waMessageId: string | null = null;
  let status = "sent";
  let error: string | null = null;
  let kind: "text" | "image" | "video" | "audio" | "document" = "text";
  const buf = file ? Buffer.from(await file.arrayBuffer()) : null;
  const mime = file ? file.type || "application/octet-stream" : null;
  const fileName = file ? path.basename(file.name).slice(0, 200) || "file" : null;
  if (buf && mime) kind = waKindForFile(mime, buf.length);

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
        payload.type = "template";
        payload.template = {
          name: template.name, language: { code: template.language },
          ...(template.params.length ? { components: [{ type: "body", parameters: template.params.map((v) => ({ type: "text", text: v || "-" })) }] } : {}),
        };
        // Show the real message text in the chat when we can look it up
        const tpl = (await listWaTemplates().catch(() => [])).find((x) => x.name === template!.name && x.language === template!.language);
        text = tpl ? tpl.body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, n: string) => template!.params[Number(n) - 1] ?? "") : `[Template ${template.name}] ${template.params.join(" | ")}`;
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
    type: kind, body: text.trim() || null, status, replyToWaId: template ? null : replyToWaId,
    ...(buf ? { mediaMime: mime, mediaName: fileName, mediaSize: buf.length, mediaState: "ready" as const } : {}),
  });
  if (buf) {
    fs.mkdirSync(path.dirname(waMediaPath(msg.id)), { recursive: true });
    fs.writeFileSync(waMediaPath(msg.id), buf);
  }
  if (!error && conv.leadId) db.lead.markResponded(conv.leadId, auth.user.id);
  return NextResponse.json({ ...msg, error }, { status: error ? 502 : 201 });
}
