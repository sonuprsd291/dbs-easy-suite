import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { vendors } from "@/lib/accounts-db";
import { bad, requireInventory } from "@/lib/inventory-api";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  const cur = vendors.get((await params).id);
  if (!cur) return bad("Supplier not found", 404);
  const v = vendors.clean((await req.json().catch(() => ({}))) as Record<string, unknown>, cur);
  if ("error" in v) return bad(v.error);
  const other = vendors.findByName(v.v.name);
  if (other && other.id !== cur.id) return bad(`A supplier called “${v.v.name}” already exists`);
  const r = vendors.update(cur.id, v.v);
  audit(auth.user.id, "inventory.supplier.update", v.v.name);
  return NextResponse.json(r);
}
