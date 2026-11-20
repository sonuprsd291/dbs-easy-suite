import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import db from "@/lib/db";
import { canSeeConversation } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { downloadMedia, waMediaPath } from "@/lib/whatsapp";

type Ctx = { params: Promise<{ id: string }> };

// Shown in the browser; everything else downloads (so uploaded HTML/SVG can't run scripts here)
const INLINE = /^(image\/(png|jpeg|gif|webp)|application\/pdf|video\/(mp4|3gpp|webm)|audio\/(aac|mp4|mpeg|ogg|amr|webm|wav|x-m4a)|video\/quicktime)$/;

export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const msg = db.message.findById(id);
  const conv = msg ? db.conversation.findById(msg.conversationId, 1) : null;
  if (!msg || !msg.mediaState || !conv || !canSeeConversation(auth.user, conv)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const file = waMediaPath(id);
  // The download may still be running, or the server restarted before it finished: try once now
  if (!fs.existsSync(file) && msg.mediaId) await downloadMedia(id); // history and phone-sent files are fetched the first time they are opened
  if (!fs.existsSync(file)) return NextResponse.json({ error: "File is not available" }, { status: 404 });

  const mime = (db.message.findById(id)?.mediaMime ?? "application/octet-stream").split(";")[0].trim();
  const size = fs.statSync(file).size;
  const inline = INLINE.test(mime);
  const EXT: Record<string, string> = {
    "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp", "application/pdf": "pdf",
    "video/mp4": "mp4", "video/3gpp": "3gp", "video/webm": "webm", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/aac": "aac",
    "audio/mp4": "m4a", "audio/amr": "amr", "audio/webm": "webm", "text/plain": "txt", "text/csv": "csv", "application/zip": "zip",
    "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "application/vnd.ms-excel": "xls", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
    "application/vnd.ms-powerpoint": "ppt", "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  };
  // Photos and voice notes arrive without a name: build one with the right extension so the OS knows what it is
  let name = msg.mediaName ?? `${msg.type}-${id.slice(0, 6)}`;
  const ext = EXT[mime];
  if (ext && !/\.[A-Za-z0-9]{1,5}$/.test(name)) name = `${name}.${ext}`;
  const headers: Record<string, string> = {
    "Content-Type": inline ? mime : "application/octet-stream",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox",
    "Cache-Control": "private, max-age=3600",
    "Accept-Ranges": "bytes",
  };

  // Byte ranges let audio and video seek
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    let start = range[1] ? parseInt(range[1], 10) : size - parseInt(range[2], 10);
    let end = range[1] && range[2] ? parseInt(range[2], 10) : size - 1;
    start = Math.max(0, start); end = Math.min(size - 1, end);
    if (start > end) return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    const buf = Buffer.alloc(end - start + 1);
    const fd = fs.openSync(file, "r");
    try { fs.readSync(fd, buf, 0, buf.length, start); } finally { fs.closeSync(fd); }
    return new NextResponse(new Uint8Array(buf), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(buf.length) },
    });
  }
  return new NextResponse(new Uint8Array(fs.readFileSync(file)), { headers: { ...headers, "Content-Length": String(size) } });
}
