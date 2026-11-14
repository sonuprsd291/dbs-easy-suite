import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { cleanRule, rules } from "@/lib/suite-automations";

type Ctx = { params: Promise<{ id: string }> };

/** Full edit (name, trigger, actions…) or just { enabled }. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const cur = rules.get((await params).id);
  if (!cur) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  if (Object.keys(body).length === 1 && typeof body.enabled === "boolean") {
    const r = rules.update(cur.id, { enabled: body.enabled });
    audit(auth.user.id, body.enabled ? "rule.on" : "rule.off", cur.name);
    return NextResponse.json(r);
  }
  const v = cleanRule(cur.app, { ...body, enabled: body.enabled ?? cur.enabled });
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  const r = rules.update(cur.id, v);
  audit(auth.user.id, "rule.update", cur.name);
  return NextResponse.json(r);
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const cur = rules.get((await params).id);
  if (!cur) return NextResponse.json({ error: "Not found" }, { status: 404 });
  rules.remove(cur.id);
  audit(auth.user.id, "rule.delete", cur.name);
  return NextResponse.json({ ok: true });
}
