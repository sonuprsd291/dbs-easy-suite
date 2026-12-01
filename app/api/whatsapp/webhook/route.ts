import { acceptsIncoming } from "@/lib/licence";
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { getWAConfig } from "@/lib/config";
import { processWhatsAppPayload } from "@/lib/wa-webhook";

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
    await processWhatsAppPayload(JSON.parse(raw));
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("WA webhook error:", err);
    return NextResponse.json({ ok: true }); // always 200 to Meta
  }
}
