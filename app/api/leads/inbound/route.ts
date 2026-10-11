/**
 * Server-to-server lead intake: Gravity Forms (webhook or PHP snippet),
 * Zapier/Make/n8n, or a custom website backend.
 *
 * Auth: header `X-CRM-Key: <key>` (or `?key=` / body `key`). Key is in Settings → Website tracking.
 * Body: JSON, form-urlencoded or multipart. Field names are matched loosely; see lib/tracking.ts.
 */
import { NextRequest, NextResponse } from "next/server";
import { createInboundLead, keyMatches } from "@/lib/inbound";
import { getBrand } from "@/lib/config";
import db from "@/lib/db";
import { readBody } from "@/lib/tracking";

export async function POST(req: NextRequest) {
  const raw = await readBody(req);
  const key = req.headers.get("x-crm-key") || req.nextUrl.searchParams.get("key") || (typeof raw.key === "string" ? raw.key : null);
  if (!keyMatches(key)) return NextResponse.json({ error: "Invalid or missing API key" }, { status: 401 });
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
export async function GET(req: NextRequest) {
  const key = req.headers.get("x-crm-key") || req.nextUrl.searchParams.get("key");
  if (!keyMatches(key)) return NextResponse.json({ error: "Invalid or missing API key" }, { status: 401 });
  return NextResponse.json({
    ok: true,
    brand: getBrand().name,
    // Lets the WordPress plugin offer each CRM custom field in its mapping screen
    customFields: db.customField.findAll().map(({ key, label, type }) => ({ key, label, type })),
  });
}
