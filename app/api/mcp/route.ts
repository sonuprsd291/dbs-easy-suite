import { NextRequest, NextResponse } from "next/server";
import { handleMcp } from "@/lib/mcp/server";

/** MCP endpoint for AI assistants (see lib/mcp). POST only: this server doesn't stream. */
export async function POST(req: NextRequest) { return handleMcp(req); }
export async function GET() { return new NextResponse(null, { status: 405, headers: { Allow: "POST" } }); }
export async function DELETE() { return new NextResponse(null, { status: 405, headers: { Allow: "POST" } }); }
