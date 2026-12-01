import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getInvoice } from "@/lib/invoice-db";
import { canSeeInvoice } from "@/lib/invoice-api";
import { repairDb } from "@/lib/packs/repair/db";
import { repairRole } from "@/lib/packs/repair/access";
import { visibleJob } from "@/lib/packs/repair/service";
import { syncDealValue } from "@/lib/packs/hooks";
import db from "@/lib/db";

/** After Billing saves an invoice made from repair jobs: link those jobs to it. ?ids=a,b  body { invoiceId } */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (repairRole(auth.user) === "technician") return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { invoiceId?: unknown };
  const inv = typeof b.invoiceId === "string" ? getInvoice(b.invoiceId) : null;
  if (!inv || inv.type !== "invoice" || !canSeeInvoice(auth.user, inv)) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  const ids = (req.nextUrl.searchParams.get("ids") ?? "").split(",").filter(Boolean).slice(0, 50);
  const linked: string[] = [];
  for (const id of ids) {
    const job = visibleJob(auth.user, id);
    // Only this customer's own invoice (one with no customer lead can't be tied to anyone's job)
    if (!job || inv.leadId !== job.leadId) continue;
    repairDb.update(job.id, { invoiceId: inv.id });
    db.leadNote.add(job.leadId, auth.user.id, `Invoice ${inv.number} made for repair ${job.code}`, "system");
    linked.push(job.code);
  }
  // The billed amount becomes the customer's deal value
  if (linked.length && inv.leadId) syncDealValue(inv.leadId);
  // Already paid when linked (paid at the counter while making it): its paid PDF goes now
  if (linked.length && inv.total > 0 && inv.paid >= inv.total) await (await import("@/lib/packs/repair/docs")).queuePaidDoc(inv.id).catch(() => {});
  return NextResponse.json({ linked });
}
