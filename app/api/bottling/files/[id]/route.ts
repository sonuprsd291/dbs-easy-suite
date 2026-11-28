import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { dispatches, grns } from "@/lib/packs/bottling/db";
import { plantFiles } from "@/lib/packs/bottling/files";
import { SEES, bad, can, inPlant, requirePlant } from "@/lib/packs/bottling/access";

type Ctx = { params: Promise<{ id: string }> };

function load(req: NextRequest, id: string) {
  const a = requirePlant(req);
  if ("error" in a) return a;
  const f = plantFiles.get(id);
  const rec = f ? (f.refType === "grn" ? grns.get(f.refId) : dispatches.get(f.refId)) : null;
  if (!f || !rec || !inPlant(a.scope, rec.locationId) || !SEES[f.refType === "grn" ? "grn" : "dispatch"].includes(a.role)) return { error: bad("Not found", 404) };
  return { a, f };
}

export async function GET(req: NextRequest, { params }: Ctx) {
  const x = load(req, (await params).id);
  if ("error" in x) return x.error;
  const data = plantFiles.read(x.f.id);
  if (!data) return bad("File is missing", 404);
  return new NextResponse(new Uint8Array(data), { headers: { "Content-Type": x.f.mime, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox", "Cache-Control": "private, max-age=3600" } });
}

/** Remove a photo: who added it, or the owner / Plant Head */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const x = load(req, (await params).id);
  if ("error" in x) return x.error;
  if (x.f.createdBy !== x.a.user.id && !can(x.a.role, "approve")) return bad("Only who added it, or the Plant Head, can remove it", 403);
  plantFiles.remove(x.f.id);
  audit(x.a.user.id, "bottling.photo.remove", x.f.refId);
  return NextResponse.json({ ok: true });
}
