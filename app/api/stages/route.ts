import { NextRequest, NextResponse } from "next/server";
import db, { STAGE_TYPES, type StageType } from "@/lib/db";
import { requireAdmin, requireUser } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(db.stage.findMany());
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 40) : "";
  if (!name) return NextResponse.json({ error: "Stage name is required" }, { status: 400 });
  if (body.type !== undefined && !STAGE_TYPES.includes(body.type)) {
    return NextResponse.json({ error: "Invalid stage type" }, { status: 400 });
  }
  const color = typeof body.color === "string" && /^#[0-9a-f]{6}$/i.test(body.color) ? body.color : undefined;
  const stage = db.stage.create({ name, color, type: body.type as StageType | undefined });
  return NextResponse.json(stage, { status: 201 });
}
