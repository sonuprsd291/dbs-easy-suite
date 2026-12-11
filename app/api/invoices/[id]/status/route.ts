import { NextRequest, NextResponse } from "next/server";
import { requireInvoiceUser, canSeeInvoice, logOnLead } from "@/lib/invoice-api";
import { audit } from "@/lib/audit";
import { getInvoice, issueBlock, setStatus, type InvoiceStatus } from "@/lib/invoice-db";

type Ctx = { params: Promise<{ id: string }> };
const ALLOWED: Record<string, InvoiceStatus[]> = {
  invoice: ["sent", "cancelled", "draft"],
  quote: ["sent", "accepted", "rejected", "draft"],
  proforma: ["sent", "accepted", "rejected", "draft"],
  receipt: ["sent", "cancelled", "draft"],
};

/** { status } — mark as sent / cancelled / accepted / rejected, or back to draft (only while nothing was paid). */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const inv = getInvoice(id);
  if (!inv || !canSeeInvoice(auth.user, inv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { status } = await req.json().catch(() => ({}));
  if (!ALLOWED[inv.type].includes(status)) return NextResponse.json({ error: "Not a valid status for this document" }, { status: 400 });
  if ((inv.type === "invoice" || inv.type === "receipt") && inv.payments.length && status !== "cancelled") return NextResponse.json({ error: `Payments are recorded on this ${inv.type === "receipt" ? "receipt" : "invoice"}` }, { status: 400 });
  if (inv.adjustments?.length && status === "cancelled") return NextResponse.json({ error: "This advance is adjusted against an invoice. Remove it from that invoice's payments first." }, { status: 400 });
  if (status === "draft" && inv.status !== "sent") return NextResponse.json({ error: "Only a sent document can go back to draft" }, { status: 400 });
  if (status === "sent" && inv.status === "draft") { const b = issueBlock(inv); if (b) return NextResponse.json({ error: b }, { status: 400 }); }
  audit(auth.user.id, `${inv.type}.${status}`, inv.number);
  logOnLead(inv, auth.user.id, `marked ${status === "sent" ? "as issued" : status}`);
  return NextResponse.json(setStatus(id, status));
}
