import { NextRequest, NextResponse } from "next/server";
import { recipients } from "@/lib/email-db";

const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/** Open pixel */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try { const r = recipients.byToken((await params).token); if (r) recipients.opened(r.id); } catch { /* never break the picture */ }
  return new NextResponse(new Uint8Array(GIF), { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, no-cache, must-revalidate, private" } });
}
