import { NextRequest, NextResponse } from "next/server";
import db, { CUSTOM_FIELD_TYPES, type CustomFieldType } from "@/lib/db";
import { requireAdmin, requireUser } from "@/lib/auth";
import { cleanOptions, isReservedKey, toFieldKey } from "@/lib/tracking";

/** Any signed-in user can read definitions (needed to show and edit values on leads). */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(db.customField.findAll());
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { label, type = "text", options, key: rawKey } = await req.json().catch(() => ({}));

  if (typeof label !== "string" || !label.trim()) return NextResponse.json({ error: "Field name is required" }, { status: 400 });
  if (!CUSTOM_FIELD_TYPES.includes(type)) return NextResponse.json({ error: "Invalid field type" }, { status: 400 });
  const key = toFieldKey(typeof rawKey === "string" && rawKey.trim() ? rawKey : label);
  if (!key) return NextResponse.json({ error: "Use letters or numbers in the field name" }, { status: 400 });
  if (isReservedKey(key)) {
    return NextResponse.json({ error: `"${label}" is already a built-in CRM field. Map it to the built-in field instead.` }, { status: 409 });
  }
  if (db.customField.findByKey(key)) return NextResponse.json({ error: "A custom field with this name already exists" }, { status: 409 });
  const opts = cleanOptions(options);
  if (type === "select" && opts.length === 0) return NextResponse.json({ error: "Add at least one option for a dropdown" }, { status: 400 });

  return NextResponse.json(db.customField.create({ key, label, type: type as CustomFieldType, options: opts }), { status: 201 });
}
