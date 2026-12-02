import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { hrSettings, saveHrSettings } from "@/lib/hr-db";
import { bad, cleanSettings, requireHr } from "@/lib/hr-api";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  return NextResponse.json({ settings: hrSettings() }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(req: NextRequest) {
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const v = cleanSettings(await req.json().catch(() => ({})), hrSettings());
  if ("error" in v) return bad(v.error);
  saveHrSettings(v.value);
  audit(auth.user.id, "hr.settings", "");
  return NextResponse.json({ settings: v.value });
}
