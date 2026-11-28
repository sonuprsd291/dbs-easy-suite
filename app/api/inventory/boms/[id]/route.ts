import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { boms, cleanBom } from "@/lib/inventory-production";
import { bad, requireMaking } from "@/lib/inventory-api";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireMaking(req, "manage");
  if ("error" in auth) return auth.error;
  const cur = boms.get((await params).id);
  if (!cur?.active) return bad("BOM not found", 404);
  const v = cleanBom((await req.json().catch(() => ({}))) as Record<string, unknown>);
  if ("error" in v) return bad(v.error);
  const b = boms.update(cur.id, v.v);
  audit(auth.user.id, "inventory.bom.update", b.name);
  return NextResponse.json(b);
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireMaking(req, "manage");
  if ("error" in auth) return auth.error;
  const cur = boms.get((await params).id);
  if (!cur) return bad("BOM not found", 404);
  boms.archive(cur.id);
  audit(auth.user.id, "inventory.bom.archive", cur.name);
  return NextResponse.json({ ok: true });
}
