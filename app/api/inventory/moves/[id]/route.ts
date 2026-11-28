import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { reverseMove } from "@/lib/inventory-db";
import { alertLow, bad, requireInventory } from "@/lib/inventory-api";

type Ctx = { params: Promise<{ id: string }> };

/** Undo a movement (books the opposite; both stay in the history). Managers only. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  const r = reverseMove((await params).id, auth.user.id);
  if ("error" in r) return bad(r.error);
  audit(auth.user.id, "inventory.move.reverse", `#${r.number}`);
  alertLow(r.low);
  return NextResponse.json({ ok: true, groupId: r.groupId, number: r.number });
}
