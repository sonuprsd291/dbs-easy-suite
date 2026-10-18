import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

const MAX = 600 * 1024;
const TYPES = ["audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/wave", "audio/ogg", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/webm"];

function sniff(b: Buffer): boolean {
  if (b.length < 12) return false;
  const s4 = b.subarray(0, 4).toString("latin1");
  if (s4 === "RIFF" && b.subarray(8, 12).toString("latin1") === "WAVE") return true; // wav
  if (s4 === "OggS") return true; // ogg
  if (b.subarray(4, 8).toString("latin1") === "ftyp") return true; // m4a / mp4 audio
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return true; // webm
  if (b.subarray(0, 3).toString("latin1") === "ID3") return true; // mp3 with tag
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return true; // mp3 / aac frame sync
  return false;
}

/** Public: played by the app when a notification arrives. */
export async function GET() {
  await connection();
  const data = db.settings.get("sound.data");
  if (!data) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(Buffer.from(data, "base64")), {
    headers: {
      "Content-Type": db.settings.get("sound.mime") || "audio/mpeg",
      "Cache-Control": "public, max-age=86400", // the URL carries ?v=<time>
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Admin: send the audio file as the request body. */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const mime = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!TYPES.includes(mime)) return NextResponse.json({ error: "Use an MP3, WAV, OGG or M4A file" }, { status: 400 });
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length === 0) return NextResponse.json({ error: "Empty file" }, { status: 400 });
  if (buf.length > MAX) return NextResponse.json({ error: "Keep the sound under 600 KB (a short alert clip of a few seconds)" }, { status: 413 });
  if (!sniff(buf)) return NextResponse.json({ error: "That file doesn't look like valid audio" }, { status: 400 });
  const url = `/api/brand/sound?v=${Date.now()}`;
  db.settings.setMany({ "sound.data": buf.toString("base64"), "sound.mime": mime === "audio/mp3" ? "audio/mpeg" : mime, "sound.url": url });
  return NextResponse.json({ ok: true, url });
}

export async function DELETE(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  for (const k of ["sound.data", "sound.mime", "sound.url"]) db.settings.delete(k);
  return NextResponse.json({ ok: true });
}
