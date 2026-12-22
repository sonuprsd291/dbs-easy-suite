import { NextRequest, NextResponse } from "next/server";
import { messages, recipients } from "@/lib/email-db";

const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/** Open pixel: campaign and sequence emails, and read receipts on inbox mail */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try { const token = (await params).token; const r = recipients.byToken(token); if (r) recipients.opened(r.id); else messages.opened(token); } catch { /* never break the picture */ }
  return new NextResponse(new Uint8Array(GIF), { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, no-cache, must-revalidate, private" } });
}
