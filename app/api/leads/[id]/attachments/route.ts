import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { visibleLead } from "@/lib/access";
import { requireUser } from "@/lib/auth";

type Ctx = { params: Promise<{ id: string }> };
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!visibleLead(auth.user, id)) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  return NextResponse.json(db.leadAttachment.list(id));
}

/** multipart/form-data with one or more "file" parts. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const lead = visibleLead(auth.user, id);
  if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });

  const form = await req.formData().catch(() => null);
  const files = (form?.getAll("file") ?? []).filter((f): f is File => typeof f !== "string");
  if (files.length === 0) return NextResponse.json({ error: "Choose a file to upload" }, { status: 400 });

  const saved = [];
  for (const f of files) {
    if (f.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: `${f.name} is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB` }, { status: 413 });
    }
    const name = f.name.replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 200) || "file";
    saved.push(db.leadAttachment.add(id, auth.user.id, name, f.type || "application/octet-stream", Buffer.from(await f.arrayBuffer())));
  }
  return NextResponse.json(saved, { status: 201 });
}
