import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { dispatches, grns } from "@/lib/packs/bottling/db";
import { plantFiles, type PlantFile } from "@/lib/packs/bottling/files";
import { bad, inPlant, requirePlant } from "@/lib/packs/bottling/access";

/** Add a photo: multipart { file } with ?ref=grn|disp&id=<id>&kind=invoice|challan|damaged|other. Whoever may enter that record may add photos to it. */
export async function POST(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const refType = sp.get("ref") as PlantFile["refType"];
  if (refType !== "grn" && refType !== "disp") return bad("Unknown record");
  const a = requirePlant(req, refType === "grn" ? "grn" : "dispatch");
  if ("error" in a) return a.error;
  const id = sp.get("id") ?? "";
  const rec = refType === "grn" ? grns.get(id) : dispatches.get(id);
  if (!rec || !inPlant(a.scope, rec.locationId)) return bad("Not found", 404);
  const f = (await req.formData().catch(() => null))?.get("file");
  if (!f || typeof f === "string") return bad("Choose a photo");
  const r = plantFiles.add({ refType, refId: id, kind: sp.get("kind") ?? "other", mime: f.type, data: Buffer.from(await f.arrayBuffer()) }, a.user.id);
  if (typeof r === "string") return bad(r);
  audit(a.user.id, `bottling.photo.${refType}`, id);
  return NextResponse.json({ file: r }, { status: 201 });
}
