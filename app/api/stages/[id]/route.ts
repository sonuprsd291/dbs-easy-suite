import { NextRequest, NextResponse } from "next/server";
import db, { STAGE_TYPES, type StageType } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!db.stage.findById(id)) return NextResponse.json({ error: "Stage not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const patch: { name?: string; color?: string; type?: StageType } = {};
  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 40) : "";
    if (!name) return NextResponse.json({ error: "Stage name is required" }, { status: 400 });
    patch.name = name;
  }
  if (body.color !== undefined) {
    if (typeof body.color !== "string" || !/^#[0-9a-f]{6}$/i.test(body.color)) {
      return NextResponse.json({ error: "Invalid color" }, { status: 400 });
    }
    patch.color = body.color;
  }
  if (body.type !== undefined) {
    if (!STAGE_TYPES.includes(body.type)) return NextResponse.json({ error: "Invalid stage type" }, { status: 400 });
    patch.type = body.type;
  }
  return NextResponse.json(db.stage.update(id, patch));
}

/** Delete a stage; its leads move to ?moveTo=<stageId> (default: first other stage). */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!db.stage.findById(id)) return NextResponse.json({ error: "Stage not found" }, { status: 404 });
  const others = db.stage.findMany().filter((s) => s.id !== id);
  if (others.length === 0) return NextResponse.json({ error: "You need at least one stage" }, { status: 400 });
  const wanted = req.nextUrl.searchParams.get("moveTo");
  const target = others.find((s) => s.id === wanted) ?? others[0];
  db.stage.remove(id, target.id);
  return NextResponse.json({ ok: true, movedTo: target.id });
}
