import { acceptsIncoming } from "@/lib/licence";
/**
 * Server-to-server lead intake: Gravity Forms (webhook or PHP snippet),
 * Zapier/Make/n8n, or a custom website backend.
 *
 * Auth: header `X-CRM-Key: <key>` (or `?key=` / body `key`). Key is in Settings → Website tracking.
 * Body: JSON, form-urlencoded or multipart. Field names are matched loosely; see lib/tracking.ts.
 */
import { NextRequest, NextResponse } from "next/server";
import { createInboundLead, keyMatches } from "@/lib/inbound";
import { getBrand, getWAConfig } from "@/lib/config";
import { appUrl } from "@/lib/app-url";
import db from "@/lib/db";
import { readBody } from "@/lib/tracking";
import { clientIp, isRateLimited, recordFailure } from "@/lib/auth";

/** Wrong-key guesses: 10 per 15 minutes per IP, on both POST and GET. */
function keyRejected(req: NextRequest, key: string | null): NextResponse | null {
  const k = `inbound|${clientIp(req)}`;
  if (isRateLimited(k, 10)) return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  if (!keyMatches(key)) { recordFailure(k); return NextResponse.json({ error: "Invalid or missing API key" }, { status: 401 }); }
  return null;
}

export async function POST(req: NextRequest) {
  if (!acceptsIncoming("crm")) return NextResponse.json({ error: "CRM is unavailable on this workspace" }, { status: 404 });
  const raw = await readBody(req);
  const key = req.headers.get("x-crm-key") || req.nextUrl.searchParams.get("key") || (typeof raw.key === "string" ? raw.key : null);
  const denied = keyRejected(req, key);
  if (denied) return denied;
  try {
    const r = await createInboundLead(req, { trusted: true, raw });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json({ success: true, id: r.id }, { status: 201 });
  } catch (err) {
    console.error("[leads/inbound]", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

/** Connection check used by the WordPress plugin: 200 with the brand name if the key is valid. */
/** Approved WhatsApp templates, for a form's instant reply (none when WhatsApp isn't set up). */
async function waTemplates() {
  const { wabaId, accessToken } = getWAConfig();
  if (!wabaId || !accessToken) return [];
  try {
    const { listWaTemplates } = await import("@/lib/wa-templates");
    const list = await Promise.race([listWaTemplates(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 8000))]);
    return list.filter((t) => t.status === "APPROVED").map((t) => ({ name: t.name, language: t.language, category: t.category, vars: t.vars, body: t.body.slice(0, 400) }));
  } catch { return []; }
}

export async function GET(req: NextRequest) {
  if (!acceptsIncoming("crm")) return NextResponse.json({ error: "CRM is unavailable on this workspace" }, { status: 404 });
  const key = req.headers.get("x-crm-key") || req.nextUrl.searchParams.get("key");
  const denied = keyRejected(req, key);
  if (denied) return denied;
  return NextResponse.json({
    ok: true,
    brand: getBrand().name,
    // Branding for the WordPress plugin's screens and its forms' default colour
    brandColor: getBrand().color,
    logoUrl: getBrand().logoUrl ? new URL(getBrand().logoUrl, appUrl() || req.nextUrl.origin).href : "",
    // Lets the WordPress plugin offer each CRM custom field in its mapping screen
    customFields: db.customField.findAll().map(({ key, label, type, options }) => ({ key, label, type, options })),
    // For a form's routing (WordPress plugin): which stage new leads start in and who gets them
    stages: db.stage.findMany().map(({ id, name }) => ({ id, name })),
    team: db.user.findAll().filter((u) => u.active).map(({ id, name }) => ({ id, name })),
    formsApi: 1,
    waTemplates: await waTemplates(),
  });
}
