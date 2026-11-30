import { NextRequest } from "next/server";
import { authServer } from "@/lib/mcp/oauth-meta";
export function GET(req: NextRequest) { return authServer(req); }
