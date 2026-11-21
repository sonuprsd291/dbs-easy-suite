import { enabledModules } from "@/lib/licence";
/**
 * Public lead endpoint for browsers: the hosted /form page and the
 * crm-track.js auto-capture on customer websites. Rate-limited per IP.
 * Server-to-server senders should use /api/leads/inbound with the API key.
 */
import { NextRequest, NextResponse } from "next/server";
import { clientIp } from "@/lib/auth";
import { createInboundLead, publicRateLimited } from "@/lib/inbound";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(req: NextRequest) {
  if (!enabledModules().includes("crm")) return NextResponse.json({ error: "CRM is unavailable on this workspace" }, { status: 404, headers: CORS });
  if (publicRateLimited(clientIp(req))) {
    return NextResponse.json({ error: "Too many submissions. Please try again later." }, { status: 429, headers: CORS });
  }
  try {
    const r = await createInboundLead(req, { trusted: false });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status, headers: CORS });
    return NextResponse.json({ success: true, id: r.id }, { status: 201, headers: CORS });
  } catch (err) {
    console.error("[form POST]", err);
    return NextResponse.json({ error: "Server error" }, { status: 500, headers: CORS });
  }
}
