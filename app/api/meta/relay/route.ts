import { NextRequest, NextResponse } from "next/server";
import { acceptsIncoming } from "@/lib/licence";
import { verifyRelay } from "@/lib/connect";
import { alertEmails, handleConnectNotice, type ConnectNotice } from "@/lib/connect-alerts";
import { logRefused } from "@/lib/meta-lead-log";
import { processPagePayload } from "@/lib/meta-page-events";
import { processWhatsAppPayload } from "@/lib/wa-webhook";

/**
 * Meta events forwarded by the DBS connect service, signed with this install's relay secret.
 * Every OK answer carries the admins' email addresses, so the service can alert them if this Suite goes down.
 */
export async function POST(req: NextRequest) {
  if (!acceptsIncoming("crm")) return new Response("Not found", { status: 404 });
  const raw = await req.text();
  if (!verifyRelay(raw, req.headers.get("x-dbs-relay-timestamp"), req.headers.get("x-dbs-relay-signature"))) {
    if (req.headers.get("x-dbs-relay-signature")) logRefused("connect", "The signature didn't match. Connect with Facebook again.");
    return new Response("Invalid signature", { status: 401 });
  }
  let body: { object?: string; entry?: unknown[]; notice?: ConnectNotice };
  try { body = JSON.parse(raw); } catch { return new Response("Bad request", { status: 400 }); }
  const ok = () => NextResponse.json({ ok: true, alerts: alertEmails() });
  if (body.object === "dbs_connect_notice") {
    if (body.notice) await handleConnectNotice(body.notice);
    return ok();
  }
  if (body.object === "whatsapp_business_account") {
    try { await processWhatsAppPayload(body); } catch (e) { console.error("[relay] whatsapp", e); }
    return ok();
  }
  return (await processPagePayload(body as never, "connect")) ? ok() : new Response("Retry", { status: 500 });
}
