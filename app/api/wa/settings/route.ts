import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { getWAConfig } from "@/lib/config";
import { requireWa } from "@/lib/wa-marketing";
import { cleanWaSettings, saveWaSettings, waSettings } from "@/lib/wa-marketing-rules";
import { autoConfig } from "@/lib/wa-auto";

export async function GET(req: NextRequest) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const c = getWAConfig();
  return NextResponse.json({ settings: waSettings(), connected: !!(c.phoneNumberId && c.accessToken), stopWorks: autoConfig().optOut });
}
export async function PUT(req: NextRequest) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const s = cleanWaSettings({ ...waSettings(), ...((await req.json().catch(() => ({}))) as object) });
  saveWaSettings(s);
  audit(g.user.id, "whatsapp.settings", JSON.stringify(s));
  return NextResponse.json({ settings: s });
}
