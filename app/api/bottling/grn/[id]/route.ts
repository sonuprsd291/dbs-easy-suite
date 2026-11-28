import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { grnReverse, grns } from "@/lib/packs/bottling/db";
import { bad, can, inPlant, requirePlant } from "@/lib/packs/bottling/access";

type Ctx = { params: Promise<{ id: string }> };

/** Reverse a receipt (Plant Head): stock goes back down; both stay in the history */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const a = requirePlant(req);
  if ("error" in a) return a.error;
  const g = grns.get((await params).id);
  if (!g || !inPlant(a.scope, g.locationId)) return bad("Receipt not found", 404);
  if (!can(a.role, "approve")) return bad("Only the Plant Head reverses a receipt", 403);
  const e = grnReverse(g.id, a.user.id); if (e) return bad(e);
  audit(a.user.id, "bottling.grn.reverse", g.ref);
  return NextResponse.json({ ok: true });
}
