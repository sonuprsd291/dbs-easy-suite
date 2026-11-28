import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { cleanPO, purchases } from "@/lib/inventory-purchase";
import { bad, requireInventory, shapePO } from "@/lib/inventory-api";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireInventory(req, "read");
  if ("error" in auth) return auth.error;
  const sp = req.nextUrl.searchParams;
  const list = purchases.list({ status: sp.get("status") || undefined, vendorId: sp.get("vendorId") || undefined, itemId: sp.get("itemId") || undefined, q: sp.get("q") || undefined });
  return NextResponse.json({ orders: list.map((p) => shapePO(p, auth.role)), counts: purchases.counts() });
}

/** New purchase order. { status: "draft" | "ordered" } */
export async function POST(req: NextRequest) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v = cleanPO(b);
  if ("error" in v) return bad(v.error);
  const po = purchases.create(v.v, v.vendor, b.status === "ordered" ? "ordered" : "draft", auth.user.id);
  audit(auth.user.id, "inventory.po.create", `${po.ref} · ${po.vendorName}`);
  return NextResponse.json(po, { status: 201 });
}
