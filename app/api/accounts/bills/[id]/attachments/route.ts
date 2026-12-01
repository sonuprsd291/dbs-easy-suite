import fs from "fs";
import path from "path";
import { createId } from "@paralleldrive/cuid2";
import { NextRequest, NextResponse } from "next/server";
import { bad, requireAccounts, tooBig } from "@/lib/accounts-api";
import { bills } from "@/lib/accounts-db";
import { canEditBill, canSeeBill } from "@/lib/accounts-bill-access";
import { UPLOAD_DIR } from "@/lib/db";

type Ctx = { params: Promise<{ id: string }> };
const MAX = 10 * 1024 * 1024;
const OK = /^(image\/(jpeg|png|webp|heic|heif|gif)|application\/pdf)$/;
const dir = (billId: string) => path.join(UPLOAD_DIR, "accounts", billId.replace(/[^a-z0-9]/gi, ""));

/** ?file=<id> — the receipt itself (inline). */
export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = requireAccounts(req, "staff");
  if ("error" in auth) return auth.error;
  const b = bills.get((await params).id);
  if (!b || !canSeeBill(auth.role, auth.user.id, b)) return bad("Not found", 404);
  const f = b.attachments.find((a) => a.id === req.nextUrl.searchParams.get("file"));
  if (!f) return bad("Not found", 404);
  const p = path.join(dir(b.id), f.id);
  if (!fs.existsSync(p)) return bad("File is missing", 404);
  return new NextResponse(new Uint8Array(fs.readFileSync(p)), { headers: {
    "Content-Type": f.mime, "Content-Disposition": `inline; filename="${f.name.replace(/[^\w.\- ]/g, "_")}"`, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff",
  } });
}

/** Upload a receipt (multipart field "file"): photos or PDF, up to 10 MB, up to 10 per entry. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireAccounts(req, "staff");
  if ("error" in auth) return auth.error;
  const b = bills.get((await params).id);
  if (!b || !canSeeBill(auth.role, auth.user.id, b)) return bad("Not found", 404);
  if (!canEditBill(auth.role, auth.user.id, b)) return bad("You can't change this", 403);
  if (b.attachments.length >= 10) return bad("Up to 10 files per entry");
  const tb = tooBig(req, MAX + 64 * 1024, "Files can be up to 10 MB");
  if (tb) return tb;
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") return bad("Choose a file");
  if (file.size > MAX) return bad("Files can be up to 10 MB");
  if (!OK.test(file.type)) return bad("Photos (JPG, PNG, HEIC) or PDF only");
  const id = createId();
  fs.mkdirSync(dir(b.id), { recursive: true });
  fs.writeFileSync(path.join(dir(b.id), id), Buffer.from(await file.arrayBuffer()));
  // Re-read now: another upload may have finished while this one was being received
  const added = bills.addAttachment(b.id, { id, name: (file.name || "receipt").slice(0, 120), mime: file.type, size: file.size }, 10);
  if (!added) { try { fs.unlinkSync(path.join(dir(b.id), id)); } catch { /* gone */ } return bad("Up to 10 files per entry"); }
  return NextResponse.json(bills.get(b.id), { status: 201 });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireAccounts(req, "staff");
  if ("error" in auth) return auth.error;
  const b = bills.get((await params).id);
  if (!b || !canSeeBill(auth.role, auth.user.id, b)) return bad("Not found", 404);
  if (!canEditBill(auth.role, auth.user.id, b)) return bad("You can't change this", 403);
  const fid = req.nextUrl.searchParams.get("file");
  if (!b.attachments.some((a) => a.id === fid)) return bad("Not found", 404);
  try { fs.unlinkSync(path.join(dir(b.id), String(fid))); } catch { /* already gone */ }
  bills.removeAttachment(b.id, String(fid));
  return NextResponse.json(bills.get(b.id));
}
