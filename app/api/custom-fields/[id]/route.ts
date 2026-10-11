import { NextRequest, NextResponse } from "next/server";
import db, { CUSTOM_FIELD_TYPES, type CustomFieldType } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { cleanOptions } from "@/lib/tracking";

type Ctx = { params: Promise<{ id: string }> };

/** Rename, change type/options or reorder. The key never changes, so mappings keep working. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const current = db.customField.findById(id);
  if (!current) return NextResponse.json({ error: "Field not found" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const patch: Parameters<typeof db.customField.update>[1] = {};
  if (body.label !== undefined) {
    if (typeof body.label !== "string" || !body.label.trim()) return NextResponse.json({ error: "Field name is required" }, { status: 400 });
    patch.label = body.label;
  }
  if (body.type !== undefined) {
    if (!CUSTOM_FIELD_TYPES.includes(body.type)) return NextResponse.json({ error: "Invalid field type" }, { status: 400 });
    patch.type = body.type as CustomFieldType;
  }
  if (body.options !== undefined) patch.options = cleanOptions(body.options);
  if (typeof body.position === "number") patch.position = body.position;
  if ((patch.type ?? current.type) === "select" && (patch.options ?? current.options).length === 0) {
    return NextResponse.json({ error: "Add at least one option for a dropdown" }, { status: 400 });
  }
  return NextResponse.json(db.customField.update(id, patch));
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  db.customField.delete(id);
  return NextResponse.json({ ok: true });
}
