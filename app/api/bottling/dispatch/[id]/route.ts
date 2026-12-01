import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { createInvoice } from "@/lib/invoice-db";
import { enabledModules } from "@/lib/licence";
import { userHasApp } from "@/lib/apps";
import { invoiceRole } from "@/lib/invoice-api";
import { dispatches, orders, products } from "@/lib/packs/bottling/db";
import { bad, can, inPlant, requirePlant } from "@/lib/packs/bottling/access";

type Ctx = { params: Promise<{ id: string }> };

/** { action: "reverse" | "invoice" | "invoiceNo", invoiceNo } */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const a = requirePlant(req);
  if ("error" in a) return a.error;
  const x = dispatches.get((await params).id);
  if (!x || !inPlant(a.scope, x.locationId)) return bad("Dispatch not found", 404);
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (b.action === "reverse") {
    if (!can(a.role, "approve")) return bad("Only the Plant Head reverses a dispatch", 403);
    const e = dispatches.reverse(x.id, a.user.id); if (e) return bad(e);
    audit(a.user.id, "bottling.dispatch.reverse", x.challan); return NextResponse.json({ ok: true });
  }
  if (b.action === "invoiceNo") {
    if (!can(a.role, "invoice") && !can(a.role, "dispatch")) return bad("Not allowed", 403);
    dispatches.setInvoice(x.id, x.invoiceId, typeof b.invoiceNo === "string" ? b.invoiceNo.trim().slice(0, 60) || null : null); return NextResponse.json({ ok: true });
  }
  if (b.action === "invoice") {
    if (!can(a.role, "invoice") || !enabledModules().includes("invoice")) return bad("Only Accounts, the Plant Head or the owner make invoices (and Billing must be on)", 403);
    if (!userHasApp(a.user, "invoice") || invoiceRole(a.user) === "viewer") return bad("You need access to Billing (not view-only) to make invoices", 403);
    if (x.invoiceId) return bad("Already invoiced");
    const o = x.orderId ? orders.get(x.orderId) : null, p = products.get(x.productId);
    if (!p || !x.boxes) return bad("Nothing to invoice on this dispatch");
    // Not the product's exact name, so Inventory's invoice link doesn't take the stock a second time
    const inv = createInvoice({ type: "invoice", customerName: o?.party ?? "Customer", issueDate: x.date, shipTo: x.deliverTo, poNumber: o?.ref ?? null,
      items: [{ description: `${p.name} · ${x.boxes} boxes · challan ${x.challan}`, hsn: "2201", qty: x.boxes * p.perBox, unit: "pcs", rate: o?.rate ?? p.mrp, gstRate: 18 }] } as never, a.user.id);
    dispatches.setInvoice(x.id, inv.id, inv.number);
    audit(a.user.id, "bottling.dispatch.invoice", `${x.challan} → ${inv.number}`);
    return NextResponse.json({ invoiceId: inv.id, number: inv.number });
  }
  return bad("Unknown action");
}
