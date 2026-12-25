import { NextRequest, NextResponse } from "next/server";
import { acceptsIncoming } from "@/lib/licence";
import { verifyRelay } from "@/lib/connect";
import { logRefused } from "@/lib/meta-lead-log";
import { processPagePayload } from "@/lib/meta-page-events";
import { processWhatsAppPayload } from "@/lib/wa-webhook";

/** Meta events forwarded by the DBS connect service, signed with this install's relay secret */
export async function POST(req: NextRequest) {
  if (!acceptsIncoming("crm")) return new Response("Not found", { status: 404 });
  const raw = await req.text();
  if (!verifyRelay(raw, req.headers.get("x-dbs-relay-timestamp"), req.headers.get("x-dbs-relay-signature"))) {
    if (req.headers.get("x-dbs-relay-signature")) logRefused("connect", "The signature didn't match. Connect with Facebook again.");
    return new Response("Invalid signature", { status: 401 });
  }
  let body: { object?: string; entry?: unknown[] };
  try { body = JSON.parse(raw); } catch { return new Response("Bad request", { status: 400 }); }
  if (body.object === "whatsapp_business_account") {
    try { await processWhatsAppPayload(body); } catch (e) { console.error("[relay] whatsapp", e); }
    return NextResponse.json({ ok: true });
  }
  const ok = await processPagePayload(body as never, "connect");
  return new Response(ok ? "OK" : "Retry", { status: ok ? 200 : 500 });
}
