import { NextRequest, NextResponse } from "next/server";
import { requireEmail } from "@/lib/email-api";
import { detectMail } from "@/lib/mail-detect";

/** Who hosts this address, so the connect form only asks for the password */
export async function GET(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const info = await detectMail(req.nextUrl.searchParams.get("email") ?? "");
  if (!info) return NextResponse.json({ provider: null });
  return NextResponse.json({ provider: { id: info.id, label: info.label, known: info.id !== "other", appPassword: info.appPassword ?? null, note: info.note ?? null } });
}
