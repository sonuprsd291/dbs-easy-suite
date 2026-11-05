import { NextRequest, NextResponse, connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import db from "@/lib/db";
import { audit } from "@/lib/audit";
import { BUILTIN_TARGETS, cleanFieldMap, getFieldMap, listQuestions } from "@/lib/meta-fieldmap";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({
    questions: await listQuestions(),
    targets: [
      ...BUILTIN_TARGETS.map((b) => ({ value: b.value, label: b.label, group: "Built-in" })),
      ...db.customField.findAll().map((f) => ({ value: `custom:${f.key}`, label: f.label, group: "Custom fields" })),
    ],
  });
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const map = cleanFieldMap(body.map);
  if (Object.keys(map).length) db.settings.set("meta.fieldMap", JSON.stringify(map)); else db.settings.delete("meta.fieldMap");
  audit(auth.user.id, "meta.fieldmap", `${Object.keys(map).length} mapped`);
  return NextResponse.json({ ok: true, saved: Object.keys(getFieldMap()).length });
}
