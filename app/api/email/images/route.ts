import { NextRequest, NextResponse } from "next/server";
import { appUrl } from "@/lib/app-url";
import { bad, requireEmail } from "@/lib/email-api";
import { MAX_IMAGE, saveImage } from "@/lib/email-images";

/** A picture for a marketing email (form field "file"). Returns the address it has in emails. */
export async function POST(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return bad("Pick a picture");
  if (file.size > MAX_IMAGE) return bad("That picture is over 2 MB. Pick a smaller one.");
  const name = saveImage(Buffer.from(await file.arrayBuffer()));
  if (!name) return bad("Use a PNG, JPG, GIF or WebP picture");
  return NextResponse.json({ url: `${appUrl()}/api/e/i/${name}` }, { status: 201 });
}
