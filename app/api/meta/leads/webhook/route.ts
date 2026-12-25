import { acceptsIncoming } from "@/lib/licence";
import { NextRequest } from "next/server";
import crypto from "crypto";
import { getLeadAdsConfig } from "@/lib/meta-leads";
import { logRefused } from "@/lib/meta-lead-log";
import { processPagePayload } from "@/lib/meta-page-events";

// GET – Meta's webhook verification handshake
export async function GET(req: NextRequest) {
  if (!acceptsIncoming("crm")) return new Response("Not found", { status: 404 });
  const q = req.nextUrl.searchParams;
  const { verifyToken } = getLeadAdsConfig();
  if (q.get("hub.mode") === "subscribe" && verifyToken && q.get("hub.verify_token") === verifyToken) {
    return new Response(q.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

// POST – "leadgen" notifications, plus Messenger / Instagram DMs and comments (lib/social.ts). Signed by Meta with the app secret.
export async function POST(req: NextRequest) {
  if (!acceptsIncoming("crm")) return new Response("Not found", { status: 404 });
  const raw = await req.text();
  const { appSecret } = getLeadAdsConfig();
  if (!appSecret) {
    console.warn("[meta leads] Webhook ignored: save the App Secret in Settings → Meta Ads → Instant Forms.");
    return new Response("App Secret not configured", { status: 401 });
  }
  const sig = Buffer.from(req.headers.get("x-hub-signature-256") ?? "");
  const expected = Buffer.from("sha256=" + crypto.createHmac("sha256", appSecret).update(raw).digest("hex"));
  if (sig.length !== expected.length || !crypto.timingSafeEqual(sig, expected)) {
    if (sig.length) logRefused("app", "The signature didn't match the App Secret saved above.");
    return new Response("Invalid signature", { status: 401 });
  }

  let body: { object?: string; entry?: { id?: string; messaging?: unknown[]; changes?: { field?: string; value?: { leadgen_id?: string } & Record<string, unknown> }[] }[] };
  try { body = JSON.parse(raw); } catch { return new Response("Bad request", { status: 400 }); }

  const failed = !(await processPagePayload(body));
  // A non-200 makes Meta retry later (we de-duplicate by lead id, so retries are safe)
  return new Response(failed ? "Retry" : "OK", { status: failed ? 500 : 200 });
}
