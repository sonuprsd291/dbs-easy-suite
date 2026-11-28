import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { audit } from "@/lib/audit";
import { bills, vendors } from "@/lib/accounts-db";
import { cleanPO, purchases } from "@/lib/inventory-purchase";
import { locations } from "@/lib/inventory-db";
import { defaultBranchId } from "@/lib/branches";
import { sellerFor } from "@/lib/invoice-db";
import { bad, canBill, requireInventory, seesCost, shapePO } from "@/lib/inventory-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireInventory(req, "read");
  if ("error" in auth) return auth.error;
  const po = purchases.get((await params).id);
  if (!po) return bad("Purchase order not found", 404);
  const receipts = purchases.receipts(po.id).map((m) => (seesCost(auth.role) ? m : { ...m, costRate: 0 }));
  const billing = canBill(auth.user);
  const billList = billing ? po.billIds.map((id) => bills.get(id)).filter(Boolean).map((b) => ({ id: b!.id, number: b!.number, billNo: b!.billNo, total: b!.total, status: b!.status })) : [];
  const v = vendors.get(po.vendorId);
  const sl = sellerFor(locations.get(po.locationId)?.branchId ?? defaultBranchId());
  const seller = { name: sl.name, address: sl.address, gstin: sl.gstin, phone: sl.phone, email: sl.email, signatory: sl.signatory ?? "", designation: sl.designation ?? "" };
  return NextResponse.json({ po: shapePO(po, auth.role), receipts, canBill: billing, bills: billList, vendor: v ? { phone: v.phone, email: v.email, address: v.address, gstin: v.gstin } : null, seller, terms: db.settings.get("inventory.poTerms") || "" });
}

/** Edit (draft/ordered, nothing received yet) or change status: { status: "ordered" | "draft" | "cancelled" | "closed" } */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  const id = (await params).id;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (typeof b.status === "string" && Object.keys(b).length === 1) {
    if (!["ordered", "draft", "cancelled", "closed"].includes(b.status)) return bad("Unknown status");
    const r = purchases.setStatus(id, b.status as "ordered");
    if (typeof r === "string") return bad(r);
    audit(auth.user.id, `inventory.po.${b.status}`, r.ref);
    return NextResponse.json(r);
  }
  const v = cleanPO(b);
  if ("error" in v) return bad(v.error);
  const r = purchases.update(id, v.v, v.vendor);
  if (typeof r === "string") return bad(r);
  audit(auth.user.id, "inventory.po.update", r.ref);
  return NextResponse.json(r);
}
