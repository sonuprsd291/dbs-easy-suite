import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { CURRENT_VERSION, compareSemver, latestVersion } from "@/lib/version";

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const latest = await latestVersion();
  return NextResponse.json({ current: CURRENT_VERSION, latest, updateAvailable: !!latest && compareSemver(latest, CURRENT_VERSION) > 0 });
}
