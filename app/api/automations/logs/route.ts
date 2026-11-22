import { NextRequest, NextResponse, connection } from "next/server";
import { recentAutomationActivity } from "@/lib/automations";
import { requireAdmin } from "@/lib/auth";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(recentAutomationActivity());
}
