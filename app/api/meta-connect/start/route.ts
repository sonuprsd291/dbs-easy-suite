import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { start } from "@/lib/meta-connect";
import { publicOrigin } from "@/lib/mcp/server";

/** { kind: "facebook" | "whatsapp" } → the link to the DBS connect service */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as { kind?: string };
  const kind = b.kind === "whatsapp" ? "whatsapp" : "facebook";
  return NextResponse.json({ url: start(kind, publicOrigin(req)) });
}
