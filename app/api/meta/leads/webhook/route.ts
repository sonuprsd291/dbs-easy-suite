import { acceptsIncoming } from "@/lib/licence";
import { NextRequest } from "next/server";
import crypto from "crypto";
import { getLeadAdsConfig, importLeadgen } from "@/lib/meta-leads";
import { handleSocialWebhook } from "@/lib/social";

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
  if (sig.length !== expected.length || !crypto.timingSafeEqual(sig, expected)) return new Response("Invalid signature", { status: 401 });

  let body: { object?: string; entry?: { id?: string; messaging?: unknown[]; changes?: { field?: string; value?: { leadgen_id?: string } & Record<string, unknown> }[] }[] };
  try { body = JSON.parse(raw); } catch { return new Response("Bad request", { status: 400 }); }

  // DMs and comments (Instagram & Facebook inbox); errors are logged, never retried
  await handleSocialWebhook(body as never).catch((e) => console.warn("[social] webhook", e instanceof Error ? e.message : e));

  let failed = false;
  for (const entry of body.entry ?? []) {
    for (const ch of entry.changes ?? []) {
      const id = ch.field === "leadgen" ? ch.value?.leadgen_id : undefined;
      if (!id) continue;
      try { await importLeadgen(String(id)); }
      catch (e) { failed = true; console.error("[meta leads] import failed:", e instanceof Error ? e.message : e); }
    }
  }
  // A non-200 makes Meta retry later (we de-duplicate by lead id, so retries are safe)
  return new Response(failed ? "Retry" : "OK", { status: failed ? 500 : 200 });
}
