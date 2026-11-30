import { NextRequest, NextResponse } from "next/server";
import { okRedirect, registerClient } from "@/lib/api-tokens";
import { clientIp, isRateLimited, recordFailure } from "@/lib/auth";
import { featureOn } from "@/lib/features";
import { corsHeaders } from "@/lib/mcp/oauth-meta";

/** RFC 7591 dynamic client registration (public clients, PKCE). Registering grants nothing by itself: a person still has to approve. */
export async function POST(req: NextRequest) {
  if (!featureOn("aiAccess")) return NextResponse.json({ error: "access_denied", error_description: "AI assistant access is switched off" }, { status: 403, headers: corsHeaders });
  const key = `oauth-reg:${clientIp(req)}`;
  if (isRateLimited(key, 30)) return NextResponse.json({ error: "slow_down" }, { status: 429, headers: corsHeaders });
  recordFailure(key); // counts registrations per IP (30 per 15 minutes)
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.filter((u): u is string => typeof u === "string").slice(0, 10) : [];
  if (!uris.length || !uris.every(okRedirect)) return NextResponse.json({ error: "invalid_redirect_uri", error_description: "Redirect URIs must be https (or http on localhost)" }, { status: 400, headers: corsHeaders });
  const c = registerClient(typeof b.client_name === "string" ? b.client_name : "AI assistant", uris);
  return NextResponse.json({
    client_id: c.id, client_name: c.name, redirect_uris: uris, client_id_issued_at: Math.floor(Date.parse(c.createdAt) / 1000),
    grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none",
  }, { status: 201, headers: corsHeaders });
}
export function OPTIONS() { return new NextResponse(null, { status: 204, headers: { ...corsHeaders, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "content-type" } }); }
