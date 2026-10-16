import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { cleanAutomation } from "@/lib/automations";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(db.automation.list());
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const clean = cleanAutomation(body);
  if ("error" in clean) return NextResponse.json({ error: clean.error }, { status: 400 });
  if (db.automation.list().length >= 50) return NextResponse.json({ error: "You can have up to 50 automations" }, { status: 400 });
  return NextResponse.json(db.automation.create({ ...clean, enabled: body.enabled !== false, createdBy: auth.user.id }), { status: 201 });
}
