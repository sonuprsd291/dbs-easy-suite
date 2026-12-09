import { defaultBranchId, getBranch } from "@/lib/branches";
import { NextRequest, NextResponse } from "next/server";
import { requireInvoiceUser, canSeeInvoice, invoiceRole, parseInvoiceBody, logOnLead, money } from "@/lib/invoice-api";
import { visibleLead, isBranchManager } from "@/lib/access";
import { userHasApp } from "@/lib/apps";
import { canManageProject, projectsOn, visibleProject } from "@/lib/projects-api";
import { logActivity, updateProject } from "@/lib/projects-db";
import { syncCustomer } from "@/lib/invoice-customers";
import { savedItems } from "@/lib/invoice-items";
import { audit } from "@/lib/audit";
import { createInvoice, getInvoice, getInvoiceDefaults, listInvoices, numberTaken, summary } from "@/lib/invoice-db";
import { isDocType, isEstimate } from "@/lib/invoice-types";

/** ?type=invoice|quote &status= &q= &leadId= &contactId= */
export async function GET(req: NextRequest) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  const q = req.nextUrl.searchParams;
  const type = q.get("type");
  const rows = listInvoices({
    type: isDocType(type) ? type : undefined,
    // The lists leave archived documents out; ?status=archived shows only them
    status: q.get("status") && q.get("status") !== "archived" ? q.get("status")! : undefined, q: q.get("q")?.slice(0, 100) || undefined,
    archived: q.get("status") === "archived" ? "only" : "exclude",
    leadId: q.get("leadId") ?? undefined, contactId: q.get("contactId") ?? undefined,
  }).filter((r) => canSeeInvoice(auth.user, r));
  // Totals only for people who may see invoices
  return NextResponse.json({ invoices: rows, summary: invoiceRole(auth.user) === "sales" ? { outstanding: 0, overdue: 0, billed: 0, collected: 0 } : summary(), advances: getInvoiceDefaults().advances });
}

export async function POST(req: NextRequest) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const parsed = parseInvoiceBody(body);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const input = parsed.input;
  if (input.type === "receipt" && invoiceRole(auth.user) === "sales") return NextResponse.json({ error: "An accountant records advance receipts" }, { status: 403 });
  if (input.type === "invoice" && invoiceRole(auth.user) === "sales" && !(isBranchManager(auth.user) && input.leadId && visibleLead(auth.user, input.leadId))) return NextResponse.json({ error: isBranchManager(auth.user) ? "Make the invoice from the customer's lead (one of your branch's leads)" : "Sales can make quotes; an accountant issues invoices" }, { status: 403 });
  if (input.leadId && !visibleLead(auth.user, input.leadId)) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  const projectId = input.type === "invoice" && typeof body.projectId === "string" ? body.projectId : "";
  if (projectId) {
    const project = projectsOn() && userHasApp(auth.user, "projects") ? visibleProject(auth.user, projectId) : null;
    if (!project || !canManageProject(auth.user, project)) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }
  if (input.number && numberTaken(input.type, input.number)) return NextResponse.json({ error: `${input.number} is already used. Pick another number or leave it blank for the next one.` }, { status: 409 });
  // Defaults from Settings when the form leaves them blank
  const defaults = getInvoiceDefaults();
  if (input.dueDate === undefined) {
    const days = input.type === "invoice" ? defaults.dueDays : defaults.quoteDays;
    // An advance receipt records money already received: no due date
    input.dueDate = input.type === "receipt" ? null : new Date(Date.parse(input.issueDate) + days * 864e5).toISOString().slice(0, 10);
  }
  // The branch's own terms first (the main branch when none is picked), then the business default
  if (input.terms === undefined) input.terms = getBranch(input.branchId || defaultBranchId())?.details.terms || defaults.terms || null;
  if (input.notes === undefined) input.notes = defaults.notes || null;
  // Save the customer (and their GSTIN / billing address) to Contacts for next time
  try {
    Object.assign(input, syncCustomer({ ...input, customerKind: body.customerKind === "business" || body.customerKind === "person" ? body.customerKind : undefined }, auth.user));
  } catch (e) {
    input.contactId = null;
    input.companyId = null;
    console.warn("[invoice-customer]", e);
  }
  // An advance received against a proforma (or quote): linked, so the tax invoice made from it sets the advance off
  const against = input.type === "receipt" && typeof body.againstId === "string" ? getInvoice(body.againstId) : null;
  const created = createInvoice(input, auth.user.id, against && isEstimate(against.type) && canSeeInvoice(auth.user, against) ? { convertedFromId: against.id } : {});
  try { savedItems.used(input.items.map((i) => i.description)); } catch { /* item list not used yet */ }
  audit(auth.user.id, `${input.type}.create`, `${created.number} · ${created.customerName}`);
  logOnLead(created, auth.user.id, `created (${money(created.total)})`);
  // Made from a finished project (Projects → Create invoice): link it back to the project
  if (projectId) {
    try {
      updateProject(projectId, { invoiceId: created.id, lastInvoicedOn: created.issueDate });
      logActivity({ projectId, userId: auth.user.id, kind: "project", text: `created invoice ${created.number}` });
    } catch (e) { console.warn("[invoice-project]", e); }
  }
  return NextResponse.json(created, { status: 201 });
}
