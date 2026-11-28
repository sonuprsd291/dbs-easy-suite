import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { boms, cleanBom } from "@/lib/inventory-production";
import { bad, requireMaking, seesCost } from "@/lib/inventory-api";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireMaking(req, "read");
  if ("error" in auth) return auth.error;
  return NextResponse.json({ boms: boms.list().map((b) => (seesCost(auth.role) ? b : { ...b, unitCost: 0, extraCost: 0 })) });
}

export async function POST(req: NextRequest) {
  const auth = requireMaking(req, "manage");
  if ("error" in auth) return auth.error;
  const v = cleanBom((await req.json().catch(() => ({}))) as Record<string, unknown>);
  if ("error" in v) return bad(v.error);
  const b = boms.create(v.v);
  audit(auth.user.id, "inventory.bom.create", b.name);
  return NextResponse.json(b, { status: 201 });
}
