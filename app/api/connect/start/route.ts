import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { easyConnectOn, isKind, start } from "@/lib/connect";
import { publicOrigin } from "@/lib/mcp/server";

/** { kind } → the link to the DBS connect service */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as { kind?: string };
  if (!easyConnectOn()) return NextResponse.json({ error: "One-click connections are turned off on this install" }, { status: 403 });
  if (!isKind(b.kind)) return NextResponse.json({ error: "Unknown connection" }, { status: 400 });
  return NextResponse.json({ url: start(b.kind, publicOrigin(req)) });
}
