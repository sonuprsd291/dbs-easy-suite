import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { vendors } from "@/lib/accounts-db";
import { purchases } from "@/lib/inventory-purchase";
import { bad, requireInventory } from "@/lib/inventory-api";

/** Suppliers: the same vendor list Accounts uses. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireInventory(req, "read");
  if ("error" in auth) return auth.error;
  const pos = purchases.list({ status: "open" });
  const list = vendors.list(req.nextUrl.searchParams.get("q") ?? "").filter((v) => !v.archived)
    .map(({ id, name, gstin, phone, email, address, state }) => ({ id, name, gstin, phone, email, address, state, openOrders: pos.filter((p) => p.vendorId === id).length }));
  return NextResponse.json({ suppliers: list });
}

export async function POST(req: NextRequest) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  const v = vendors.clean((await req.json().catch(() => ({}))) as Record<string, unknown>);
  if ("error" in v) return bad(v.error);
  if (vendors.findByName(v.v.name)) return bad(`A supplier called “${v.v.name}” already exists`);
  const r = vendors.create(v.v);
  audit(auth.user.id, "inventory.supplier.create", r.name);
  return NextResponse.json(r, { status: 201 });
}
