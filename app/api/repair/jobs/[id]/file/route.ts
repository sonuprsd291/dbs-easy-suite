import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { repairDb } from "@/lib/packs/repair/db";
import { repairRole } from "@/lib/packs/repair/access";
import { visibleJob } from "@/lib/packs/repair/service";

type Ctx = { params: Promise<{ id: string }> };
const KINDS = { photo: "photoId", proof: "paymentProofId" } as const;
const IMAGES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX = 8 * 1024 * 1024;

/** A job's device photo (?kind=photo) or payment screenshot (?kind=proof). Kept with the lead's files; anyone who can see the job can see it. */
export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const job = visibleJob(auth.user, (await params).id);
  const kind = req.nextUrl.searchParams.get("kind") as keyof typeof KINDS;
  const attId = job && KINDS[kind] ? job[KINDS[kind]] : null;
  const att = attId ? db.leadAttachment.findById(attId) : null;
  if (!job || !att || att.leadId !== job.leadId) return NextResponse.json({ error: "Not found" }, { status: 404 });
  let data: Buffer;
  try { data = fs.readFileSync(db.leadAttachment.filePath(att.id)); } catch { return NextResponse.json({ error: "File is missing" }, { status: 404 }); }
  return new NextResponse(new Uint8Array(data), { headers: {
    "Content-Type": IMAGES.has(att.mime) ? att.mime : "application/octet-stream", "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox", "Cache-Control": "private, max-age=0, must-revalidate",
  } });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const job = visibleJob(auth.user, (await params).id);
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  const kind = req.nextUrl.searchParams.get("kind") as keyof typeof KINDS;
  if (!KINDS[kind]) return NextResponse.json({ error: "Unknown file" }, { status: 400 });
  if (kind === "proof" && repairRole(auth.user) === "technician") return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const f = (await req.formData().catch(() => null))?.get("file");
  if (!f || typeof f === "string") return NextResponse.json({ error: "Choose a photo" }, { status: 400 });
  if (!IMAGES.has(f.type)) return NextResponse.json({ error: "Use a photo (JPG, PNG or WebP)" }, { status: 400 });
  if (f.size > MAX) return NextResponse.json({ error: "The photo is larger than 8 MB" }, { status: 413 });
  const att = db.leadAttachment.add(job.leadId, auth.user.id, `${job.code}-${kind}.${f.type.split("/")[1]}`, f.type, Buffer.from(await f.arrayBuffer()));
  repairDb.update(job.id, { [KINDS[kind]]: att.id });
  return NextResponse.json({ ok: true });
}
