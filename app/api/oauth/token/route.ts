import { NextRequest, NextResponse } from "next/server";
import { exchangeCode, refreshTokens } from "@/lib/api-tokens";
import { featureOn } from "@/lib/features";
import { corsHeaders } from "@/lib/mcp/oauth-meta";

/** OAuth token endpoint: authorization_code (with PKCE) and refresh_token grants */
export async function POST(req: NextRequest) {
  const bad = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: { ...corsHeaders, "Cache-Control": "no-store" } });
  if (!featureOn("aiAccess")) return bad("access_denied", 403);
  let p: URLSearchParams;
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const j = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    p = new URLSearchParams(Object.entries(j).map(([k, v]) => [k, String(v)]));
  } else p = new URLSearchParams(await req.text());
  // Public clients send client_id in the body; accept HTTP Basic too
  let clientId = p.get("client_id") ?? "";
  const basic = req.headers.get("authorization")?.match(/^Basic\s+(.+)$/i)?.[1];
  if (!clientId && basic) { try { clientId = decodeURIComponent(Buffer.from(basic, "base64").toString().split(":")[0]); } catch { /* bad header */ } }
  if (!clientId) return bad("invalid_client", 401);
  const grant = p.get("grant_type");
  const r = grant === "authorization_code" ? exchangeCode(p.get("code") ?? "", clientId, p.get("redirect_uri") ?? "", p.get("code_verifier") ?? "")
    : grant === "refresh_token" ? refreshTokens(p.get("refresh_token") ?? "", clientId)
    : { error: "unsupported_grant_type" };
  if ("error" in r) return bad(r.error);
  return NextResponse.json(r, { headers: { ...corsHeaders, "Cache-Control": "no-store", Pragma: "no-cache" } });
}
export function OPTIONS() { return new NextResponse(null, { status: 204, headers: { ...corsHeaders, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "content-type, authorization" } }); }
