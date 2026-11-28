import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { workOrders } from "@/lib/inventory-production";
import { bad, isDate, requireMaking, seesCost } from "@/lib/inventory-api";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireMaking(req, "read");
  if ("error" in auth) return auth.error;
  const list = workOrders.list({ status: req.nextUrl.searchParams.get("status") || undefined });
  return NextResponse.json({ orders: seesCost(auth.role) ? list : list.map((w) => ({ ...w, cost: 0 })), counts: workOrders.counts() });
}

export async function POST(req: NextRequest) {
  const auth = requireMaking(req, "manage");
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const w = workOrders.create({ bomId: String(b.bomId ?? ""), qty: Number(b.qty), locationId: String(b.locationId ?? ""), dueDate: isDate(b.dueDate) ? b.dueDate : null, notes: typeof b.notes === "string" ? b.notes.trim().slice(0, 1000) || null : null }, auth.user.id);
  if (typeof w === "string") return bad(w);
  audit(auth.user.id, "inventory.wo.create", `${w.ref} · ${w.itemName} × ${w.qty}`);
  return NextResponse.json(w, { status: 201 });
}
