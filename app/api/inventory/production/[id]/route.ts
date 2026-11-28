import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { listMoves } from "@/lib/inventory-db";
import { boms, needs, workOrders } from "@/lib/inventory-production";
import { bad, requireMaking, seesCost } from "@/lib/inventory-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireMaking(req, "read");
  if ("error" in auth) return auth.error;
  const w = workOrders.get((await params).id);
  if (!w) return bad("Work order not found", 404);
  const bom = boms.get(w.bomId);
  const left = Math.max(0, w.qty - w.produced);
  const cost = seesCost(auth.role);
  return NextResponse.json({
    wo: cost ? w : { ...w, cost: 0 }, bom: bom && (cost ? bom : { ...bom, unitCost: 0, extraCost: 0 }),
    needs: bom ? needs(bom, left || w.qty, w.locationId).map((n) => (cost ? n : { ...n, costRate: 0 })) : [],
    moves: listMoves({ refType: "wo", refId: w.id, limit: 500 }).map((m) => (cost ? m : { ...m, costRate: 0 })),
  });
}

/** { status: "in_progress" | "cancelled" | "done" } */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireMaking(req, "manage");
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as { status?: string };
  if (!["in_progress", "cancelled", "done"].includes(b.status ?? "")) return bad("Unknown status");
  const r = workOrders.setStatus((await params).id, b.status as "done");
  if (typeof r === "string") return bad(r);
  audit(auth.user.id, `inventory.wo.${b.status}`, r.ref);
  return NextResponse.json(r);
}
