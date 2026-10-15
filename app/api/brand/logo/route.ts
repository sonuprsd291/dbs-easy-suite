import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

const MAX = 1024 * 1024; // 1 MB
const TYPES = ["image/png", "image/jpeg", "image/webp", "image/svg+xml", "image/x-icon", "image/vnd.microsoft.icon"];

function sniff(buf: Buffer, mime: string): boolean {
  if (mime === "image/png") return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === "image/jpeg") return buf[0] === 0xff && buf[1] === 0xd8;
  if (mime === "image/webp") return buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP";
  if (mime === "image/svg+xml") return /<svg[\s>]/i.test(buf.subarray(0, 2048).toString("utf8"));
  return buf.length > 4 && buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0; // .ico
}

/** Public: the logo is shown on the login page and used as the browser tab icon. */
export async function GET() {
  await connection();
  const data = db.settings.get("logo.data");
  if (!data) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(Buffer.from(data, "base64")), {
    headers: {
      "Content-Type": db.settings.get("logo.mime") || "image/png",
      "Cache-Control": "public, max-age=86400", // the URL carries ?v=<time>, so a new upload busts it
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox", // an uploaded SVG can't run scripts
    },
  });
}

/** Admin: send the image file as the request body. */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const mime = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!TYPES.includes(mime)) return NextResponse.json({ error: "Use a PNG, JPG, WebP, SVG or ICO image" }, { status: 400 });
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length === 0) return NextResponse.json({ error: "Empty file" }, { status: 400 });
  if (buf.length > MAX) return NextResponse.json({ error: "Logo must be under 1 MB" }, { status: 413 });
  if (!sniff(buf, mime)) return NextResponse.json({ error: "That file doesn't look like a valid image" }, { status: 400 });
  const url = `/api/brand/logo?v=${Date.now()}`;
  db.settings.setMany({ "logo.data": buf.toString("base64"), "logo.mime": mime, "brand.logoUrl": url });
  return NextResponse.json({ ok: true, url });
}

export async function DELETE(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  db.settings.delete("logo.data");
  db.settings.delete("logo.mime");
  db.settings.delete("brand.logoUrl");
  return NextResponse.json({ ok: true });
}
