import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import db from "@/lib/db";
import { userHasApp } from "@/lib/apps";
import { parseEnabled } from "@/lib/modules";
import { stateFromGstin } from "@/lib/gst";
import { createInvoice, getInvoiceDefaults, getSeller } from "@/lib/invoice-db";
import { markBilled, unbilledTime, updateProject } from "@/lib/projects-db";
import { bad, canManageProject, notFound, requireProjectsUser, visibleProject } from "@/lib/projects-api";

type Ctx = { params: Promise<{ id: string }> };
const MONTH = (d: Date) => d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });

/**
 * Make a draft invoice in Invoicing from the project, by its billing type:
 * retainer → this month's fee; fixed → the price (or { amount } for an advance/milestone, in paise);
 * hourly → every unbilled billable hour × the hourly rate (those hours are then marked billed).
 * { gstRate? (default 18), amount?, note? }
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const p = visibleProject(auth.user, (await params).id);
  if (!p) return notFound();
  if (!canManageProject(auth.user, p)) return bad("Only the project lead or a manager can bill a project", 403);
  if (!parseEnabled(db.settings.get("modules.enabled")).includes("invoice")) return bad("Switch on Invoicing to bill projects");
  if (!userHasApp(auth.user, "invoice") || !(auth.user.role === "admin" || auth.user.appRoles?.invoice === "accountant")) return bad("You need Accountant access in Invoicing to create invoices", 403);
  if (p.billingType === "none") return bad("This project isn't billed. Set a billing type first.");

  const b = await req.json().catch(() => ({}));
  const gstRate = b.gstRate === undefined ? 18 : Number(b.gstRate);
  if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 28) return bad("GST must be between 0 and 28");

  let item: { description: string; qty: number; unit: string | null; rate: number };
  let timeIds: string[] = [];
  if (p.billingType === "retainer") {
    if (!p.amount) return bad("Set the monthly fee on the project first");
    item = { description: `${p.name}: monthly retainer, ${MONTH(new Date())}`, qty: 1, unit: null, rate: p.amount };
  } else if (p.billingType === "fixed") {
    const amt = b.amount !== undefined ? Math.round(Number(b.amount)) : p.amount;
    if (!Number.isFinite(amt) || amt <= 0) return bad("Enter the amount to bill");
    item = { description: b.amount !== undefined && amt !== p.amount ? `${p.name}: part payment` : p.name, qty: 1, unit: null, rate: amt };
  } else {
    if (!p.amount) return bad("Set the hourly rate on the project first");
    const logs = unbilledTime(p.id);
    const minutes = logs.reduce((s, l) => s + l.minutes, 0);
    if (!minutes) return bad("There's no unbilled time on this project");
    timeIds = logs.map((l) => l.id);
    item = { description: `${p.name}: time`, qty: Math.round((minutes / 60) * 100) / 100, unit: "hrs", rate: p.amount };
  }

  const c = p.contactId ? db.contact.findById(p.contactId) : null;
  const seller = getSeller();
  const d = getInvoiceDefaults();
  const issue = new Date().toISOString().slice(0, 10);
  const inv = createInvoice({
    type: "invoice", contactId: c?.id ?? null, customerName: (c ? c.company || c.name : p.clientName) || p.name,
    customerPhone: c?.phone ?? null, customerEmail: c?.email ?? null, customerGstin: c?.gstin ?? null, customerAddress: c?.billingAddress ?? null,
    placeOfSupply: stateFromGstin(c?.gstin) || seller.state || null, issueDate: issue,
    dueDate: new Date(Date.now() + d.dueDays * 864e5).toISOString().slice(0, 10),
    notes: typeof b.note === "string" && b.note.trim() ? b.note.trim().slice(0, 2000) : d.notes || null, terms: d.terms || null,
    items: [{ ...item, hsn: null, discountPct: 0, gstRate }],
  }, auth.user.id);
  if (timeIds.length) markBilled(timeIds, inv.id);
  updateProject(p.id, { lastInvoicedOn: issue });
  audit(auth.user.id, "project.invoice", `${p.name} → ${inv.number}`);
  return NextResponse.json({ invoiceId: inv.id, number: inv.number }, { status: 201 });
}
