import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { audit } from "@/lib/audit";
import { bills, vendors } from "@/lib/accounts-db";
import { approvalLimit, cleanPO, purchases } from "@/lib/inventory-purchase";
import { locations } from "@/lib/inventory-db";
import { defaultBranchId } from "@/lib/branches";
import { sellerFor } from "@/lib/invoice-db";
import { askApproval, bad, canBill, requireInventory, seesCost, shapePO } from "@/lib/inventory-api";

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
    if (!["ordered", "draft", "cancelled", "closed", "approve", "reject"].includes(b.status)) return bad("Unknown status");
    const cur = purchases.get(id);
    if (!cur) return bad("Purchase order not found", 404);
    let to = b.status as "ordered" | "draft" | "cancelled" | "closed" | "pending";
    if (b.status === "approve" || b.status === "reject") {
      if (auth.user.role !== "admin") return bad("Only an admin can approve purchase orders", 403);
      if (cur.status !== "pending") return bad("This order isn't waiting for approval");
      to = b.status === "approve" ? "ordered" : "draft";
    } else if (b.status === "ordered" && cur.status === "pending") return bad("This order is waiting for an admin's approval");
    else if (b.status === "ordered" && auth.user.role !== "admin" && approvalLimit() > 0 && cur.total > approvalLimit()) to = "pending";
    const r = purchases.setStatus(id, to);
    if (typeof r === "string") return bad(r);
    if (to === "pending") askApproval(r.ref, r.id, r.total, auth.user.name);
    audit(auth.user.id, `inventory.po.${b.status}`, r.ref);
    return NextResponse.json(r);
  }
  const v = cleanPO(b);
  if ("error" in v) return bad(v.error);
  const was = purchases.get(id);
  let r = purchases.update(id, v.v, v.vendor);
  if (typeof r === "string") return bad(r);
  audit(auth.user.id, "inventory.po.update", r.ref);
  // A non-admin raising an ordered or waiting PO above the limit needs (fresh) approval
  if (auth.user.role !== "admin" && approvalLimit() > 0 && r.total > approvalLimit() && (r.status === "ordered" || (r.status === "pending" && r.total !== was?.total))) {
    r = purchases.backToApproval(id);
    askApproval(r.ref, r.id, r.total, auth.user.name);
  }
  return NextResponse.json(r);
}
