import { NextRequest, NextResponse } from "next/server";
import { publicOrigin } from "./server";

const cors = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };

/** RFC 9728: where the MCP server is and who issues its tokens (this same workspace) */
export function protectedResource(req: NextRequest) {
  const o = publicOrigin(req);
  return NextResponse.json({ resource: `${o}/api/mcp`, authorization_servers: [o], bearer_methods_supported: ["header"], resource_name: "DBS Easy Business Suite", scopes_supported: ["mcp"] }, { headers: cors });
}

/** RFC 8414: the OAuth endpoints */
export function authServer(req: NextRequest) {
  const o = publicOrigin(req);
  return NextResponse.json({
    issuer: o,
    authorization_endpoint: `${o}/oauth/authorize`,
    token_endpoint: `${o}/api/oauth/token`,
    registration_endpoint: `${o}/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["mcp"],
  }, { headers: cors });
}
export const corsHeaders = cors;
