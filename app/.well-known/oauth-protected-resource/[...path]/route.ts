import { NextRequest } from "next/server";
import { protectedResource } from "@/lib/mcp/oauth-meta";
export function GET(req: NextRequest) { return protectedResource(req); }
