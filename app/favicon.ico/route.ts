import { NextRequest, NextResponse, connection } from "next/server";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import db from "@/lib/db";

/**
 * Browsers always ask for /favicon.ico, so this is where the branding logo becomes the tab icon.
 * Uploaded logo → served directly. Logo URL → redirect to it. Neither → the default icon.
 */
export async function GET(req: NextRequest) {
  await connection();
  const data = db.settings.get("logo.data");
  if (data) {
    const etag = `"${crypto.createHash("sha1").update(data).digest("hex").slice(0, 16)}"`;
    const headers = { ETag: etag, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" };
    if (req.headers.get("if-none-match") === etag) return new NextResponse(null, { status: 304, headers });
    return new NextResponse(new Uint8Array(Buffer.from(data, "base64")), { headers: { ...headers, "Content-Type": db.settings.get("logo.mime") || "image/png" } });
  }
  const external = db.settings.get("brand.logoUrl") || process.env.NEXT_PUBLIC_BRAND_LOGO_URL || "";
  if (/^https?:\/\//.test(external)) return NextResponse.redirect(external, 307);
  const fallback = fs.readFileSync(path.join(process.cwd(), "public", "default-favicon.ico"));
  return new NextResponse(new Uint8Array(fallback), { headers: { "Content-Type": "image/x-icon", "Cache-Control": "public, max-age=3600" } });
}
