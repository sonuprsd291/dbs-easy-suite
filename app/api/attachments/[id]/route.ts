import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import db from "@/lib/db";
import { visibleLead } from "@/lib/access";
import { requireUser } from "@/lib/auth";

type Ctx = { params: Promise<{ id: string }> };

// Only these render in the browser; everything else downloads (stops uploaded HTML/SVG running scripts here)
const INLINE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"]);

export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const att = db.leadAttachment.findById(id);
  if (!att || !visibleLead(auth.user, att.leadId)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  let data: Buffer;
  try { data = fs.readFileSync(db.leadAttachment.filePath(id)); } catch { return NextResponse.json({ error: "File is missing" }, { status: 404 }); }
  const inline = INLINE.has(att.mime);
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": inline ? att.mime : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(att.filename)}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
      "Cache-Control": "private, max-age=0, must-revalidate",
    },
  });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const att = db.leadAttachment.findById(id);
  if (!att || !visibleLead(auth.user, att.leadId)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (att.userId !== auth.user.id && auth.user.role !== "admin") {
    return NextResponse.json({ error: "You can only delete files you uploaded" }, { status: 403 });
  }
  db.leadAttachment.remove(id);
  return NextResponse.json({ ok: true });
}
