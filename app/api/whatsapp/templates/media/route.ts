import { NextRequest, NextResponse } from "next/server";
import path from "path";
import { requireAdmin } from "@/lib/auth";
import { MAX_HEADER_BYTES, saveTemplateMedia } from "@/lib/wa-templates";

/** Admin: save (or replace) the file sent in the header of an existing image/video/document template. multipart: name, language, format, file */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const form = await req.formData().catch(() => null);
  const name = form?.get("name")?.toString() ?? "";
  const language = form?.get("language")?.toString() ?? "en";
  const fmt = form?.get("format")?.toString() ?? "";
  const f = form?.get("file");
  if (!/^[a-z0-9_]{1,120}$/.test(name) || !/^[a-z]{2}(_[A-Z]{2})?$/.test(language) || !(fmt in MAX_HEADER_BYTES) || !f || typeof f === "string") {
    return NextResponse.json({ error: "Choose a file for this template" }, { status: 400 });
  }
  if (!f.size) return NextResponse.json({ error: "Choose a file that isn’t empty" }, { status: 400 });
  const mime = (f.type || "").toLowerCase();
  const okMime = fmt === "IMAGE" ? ["image/jpeg", "image/png"] : fmt === "VIDEO" ? ["video/mp4", "video/3gpp"] : ["application/pdf"];
  if (!okMime.includes(mime)) return NextResponse.json({ error: fmt === "IMAGE" ? "Use a JPG or PNG image" : fmt === "VIDEO" ? "Use an MP4 video" : "Use a PDF" }, { status: 400 });
  if (f.size > MAX_HEADER_BYTES[fmt]) return NextResponse.json({ error: `That file is too big (max ${MAX_HEADER_BYTES[fmt] / 1024 / 1024} MB)` }, { status: 413 });
  saveTemplateMedia(name, language, Buffer.from(await f.arrayBuffer()), mime, path.basename(f.name).slice(0, 120) || "header");
  return NextResponse.json({ ok: true });
}
