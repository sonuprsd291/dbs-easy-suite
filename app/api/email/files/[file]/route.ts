import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { edb, threads } from "@/lib/email-db";
import { canSeeThread, notFound, requireEmail } from "@/lib/email-api";
import { FILE_DIR } from "@/lib/email-send";

/** An email attachment, for people who can see its conversation. ?download=1 saves it. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ file: string }> }) {
  const g = requireEmail(req);
  if ("error" in g) return g.error;
  const file = (await params).file;
  if (!/^[\w]+(\.\w+)?$/.test(file)) return notFound();
  const row = edb().prepare("SELECT threadId, attachments FROM EmailMessage WHERE attachments LIKE ? LIMIT 1").get(`%"file":"${file}"%`) as { threadId: string; attachments: string } | undefined;
  if (!row || !canSeeThread(g.user, threads.get(row.threadId))) return notFound();
  const a = (JSON.parse(row.attachments) as { name: string; mime: string; file: string }[]).find((x) => x.file === file);
  const p = path.join(FILE_DIR, file);
  if (!a || !fs.existsSync(p)) return notFound();
  // Only pictures and PDFs show in the browser; anything else downloads
  const inline = req.nextUrl.searchParams.get("download") !== "1" && /^(image\/(png|jpe?g|gif|webp)|application\/pdf)$/.test(a.mime);
  return new NextResponse(new Uint8Array(fs.readFileSync(p)), { headers: {
    "Content-Type": inline ? a.mime : "application/octet-stream",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(a.name)}`,
    "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600",
  } });
}
