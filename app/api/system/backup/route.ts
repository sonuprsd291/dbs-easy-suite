import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { backupPath, createBackup, listBackups } from "@/lib/backup";
import { audit } from "@/lib/audit";
import { isIssuer } from "@/lib/licence";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  // The issuer's backups hold every client's licence key, so only its Owner may download them
  const canDownload = !isIssuer() || !!auth.raw.isOwner;
  const name = req.nextUrl.searchParams.get("download");
  if (name) {
    if (!canDownload) return NextResponse.json({ error: "Only the Owner can download backups" }, { status: 403 });
    const file = backupPath(name);
    if (!file) return NextResponse.json({ error: "Backup not found" }, { status: 404 });
    audit(auth.user.id, "backup.download", name);
    return new NextResponse(new Uint8Array(fs.readFileSync(file)), {
      headers: { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
    });
  }
  return NextResponse.json(listBackups().map((b) => ({ ...b, canDownload })));
}

export async function POST(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = await createBackup();
  audit(auth.user.id, "backup.create", b.name);
  return NextResponse.json(b, { status: 201 });
}
