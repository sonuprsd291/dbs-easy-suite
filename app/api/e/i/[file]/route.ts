import { NextRequest, NextResponse } from "next/server";
import { readImage } from "@/lib/email-images";

/** A picture inside a marketing email, loaded by the reader's mail app */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ file: string }> }) {
  const img = readImage((await params).file);
  if (!img) return new NextResponse(null, { status: 404 });
  return new NextResponse(new Uint8Array(img.data), { headers: { "Content-Type": img.mime, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" } });
}
