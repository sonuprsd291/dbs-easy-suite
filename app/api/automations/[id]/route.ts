import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { cleanAutomation } from "@/lib/automations";

type Ctx = { params: Promise<{ id: string }> };

/** Either { enabled } to switch it on/off, or a full definition to edit it. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const cur = db.automation.findById(id);
  if (!cur) return NextResponse.json({ error: "Automation not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  if (Object.keys(body).length === 1 && typeof body.enabled === "boolean") {
    return NextResponse.json(db.automation.update(id, { enabled: body.enabled }));
  }
  const clean = cleanAutomation(body);
  if ("error" in clean) return NextResponse.json({ error: clean.error }, { status: 400 });
  // Changing what it listens for restarts its clock; editing only the name/actions keeps it
  const sameTrigger = clean.trigger === cur.trigger && JSON.stringify(clean.config) === JSON.stringify(cur.config);
  return NextResponse.json(db.automation.update(id, {
    name: clean.name, actions: clean.actions,
    ...(sameTrigger ? {} : { trigger: clean.trigger, config: clean.config }),
    ...(typeof body.enabled === "boolean" ? { enabled: body.enabled } : {}),
  }));
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  db.automation.delete(id);
  return NextResponse.json({ ok: true });
}
