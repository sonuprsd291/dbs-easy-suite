import fs from "node:fs";
import { NextRequest, NextResponse } from "next/server";
import { photoPath } from "@/lib/hr-db";
import { notFound, requireHr } from "@/lib/hr-api";

/** A punch-in selfie (HR managers only). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const p = photoPath((await params).id);
  if (!p || !fs.existsSync(p)) return notFound();
  return new NextResponse(new Uint8Array(fs.readFileSync(p)), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" } });
}
