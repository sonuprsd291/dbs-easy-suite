/** DBS Easy Invoice: shared bits for the API routes (guards and input checks). */
import { featureOn } from "@/lib/features";
import { businessToday } from "@/lib/business-date";
import { baseFor } from "@/lib/app-url";
import { enabledModules } from "@/lib/licence";
import { cleanUnit } from "@/lib/units";
import { NextRequest, NextResponse } from "next/server";
import db, { type PublicUser } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { isBranchManager, visibleLead } from "@/lib/access";
import { moduleOn } from "@/lib/modules";
import { GST_STATES } from "@/lib/gst";
import type { InvoiceFull, InvoiceInput } from "@/lib/invoice-db";
import { docLabel, gstNumbered, isDocType, type DocType } from "@/lib/invoice-types";

export const invoiceModuleOn = () => moduleOn(enabledModules(), "invoice");

/** What this person may do in Invoicing. Admins count as Accountant. */
export function invoiceRole(user: Pick<PublicUser, "role" | "appRoles">): "accountant" | "sales" | "viewer" {
  return user.role === "admin" ? "accountant" : user.appRoles?.invoice ?? "sales";
}

/**
 * Signed-in user, and the Easy Invoice module must be switched on.
 * Viewers can only read; Sales can't turn quotes into invoices (that's an accountant's call).
 */
export function requireInvoiceUser(req: NextRequest): { user: PublicUser } | { error: NextResponse } {
  const auth = requireUser(req);
  if ("error" in auth) return auth;
  if (!invoiceModuleOn()) return { error: NextResponse.json({ error: "Easy Invoice is switched off" }, { status: 404 }) };
  const role = invoiceRole(auth.user);
  if (role === "viewer" && req.method !== "GET") return { error: NextResponse.json({ error: "You have view-only access to Invoicing" }, { status: 403 }) };
  if (role === "sales" && !isBranchManager(auth.user) && req.nextUrl.pathname.endsWith("/convert")) return { error: NextResponse.json({ error: "Ask an accountant to turn this quote into an invoice" }, { status: 403 }) };
  return { user: auth.user };
}

/**
 * Accountants (and admins) and Viewers see every document. Sales see quotes only, and only for
 * leads they can see (or ones they made / with no lead).
 */
export function canSeeInvoice(user: PublicUser, inv: Pick<InvoiceFull, "leadId" | "createdBy"> & { type?: string }): boolean {
  const role = invoiceRole(user);
  if (role !== "sales") return true;
  // Branch managers run their branch: invoices too, for the leads they can see
  if (inv.type && inv.type !== "quote" && inv.type !== "proforma" && !(isBranchManager(user) && inv.leadId)) return false;
  if (!inv.leadId) return true;
  return !!visibleLead(user, inv.leadId) || inv.createdBy === user.id;
}

export function publicBase(req: NextRequest) {
  return baseFor(req);
}

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v));
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** Optional text: undefined when not sent (leave as is), null when cleared. */
const opt = (v: unknown, max: number) => (v === undefined ? undefined : str(v, max) || null);

/** Validate a request body into an InvoiceInput. Money is whole paise. */
export function parseInvoiceBody(body: Record<string, unknown>, fallbackType?: DocType): { error: string } | { input: InvoiceInput } {
  const type = isDocType(body.type) ? body.type : fallbackType;
  if (!type) return { error: "type must be invoice, quote, proforma or receipt" };
  const customerName = str(body.customerName, 200);
  if (!customerName) return { error: "Customer name is required" };
  const issueDate = isDate(body.issueDate) ? body.issueDate : businessToday();
  const dueDate = body.dueDate === undefined ? undefined : body.dueDate === null || body.dueDate === "" ? null : isDate(body.dueDate) ? body.dueDate : "bad";
  if (dueDate === "bad") return { error: "Invalid due date" };
  const pos = str(body.placeOfSupply, 2);
  if (pos && !GST_STATES.some((s) => s.code === pos)) return { error: "Unknown place of supply" };
  const gstin = str(body.customerGstin, 20).toUpperCase();
  if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) return { error: "Customer GSTIN doesn't look right (15 characters)" };

  if (typeof body.irn === "string" && body.irn.trim() && !/^[0-9a-f]{64}$/i.test(body.irn.trim())) return { error: "IRN is the 64-character code from the e-invoice portal" };
  // Their own number (Rule 46: letters, digits, "/" and "-", up to 16 for a tax invoice). Empty = the next number.
  const number = str(body.number, 40);
  if (number && !/^[A-Za-z0-9][A-Za-z0-9\/-]*$/.test(number)) return { error: "Invoice number can use letters, digits, / and - only" };
  if (number && gstNumbered(type) && number.length > 16) return { error: `${docLabel(type)} number can be at most 16 characters (GST rule)` };
  const raw = Array.isArray(body.items) ? body.items : [];
  if (raw.length === 0) return { error: "Add at least one item" };
  if (raw.length > 100) return { error: "Too many items (100 max)" };
  const items: InvoiceInput["items"] = [];
  for (const [i, r] of raw.entries()) {
    const it = (r ?? {}) as Record<string, unknown>;
    const description = str(it.description, 500);
    const qty = Number(it.qty), rate = Number(it.rate), disc = Number(it.discountPct ?? 0), gst = Number(it.gstRate ?? 0);
    if (!description) return { error: `Item ${i + 1}: write a description` };
    if (!Number.isFinite(qty) || qty <= 0 || qty > 1e7) return { error: `Item ${i + 1}: quantity must be more than 0` };
    if (!Number.isFinite(rate) || rate < 0 || rate > 1e12) return { error: `Item ${i + 1}: price must be 0 or more` };
    if (!Number.isFinite(disc) || disc < 0 || disc > 100) return { error: `Item ${i + 1}: discount must be 0 to 100` };
    if (!Number.isFinite(gst) || gst < 0 || gst > 100) return { error: `Item ${i + 1}: GST must be 0 to 100` };
    items.push({ description, hsn: str(it.hsn, 20) || null, qty, unit: cleanUnit(str(it.unit, 20)), rate: Math.round(rate), discountPct: disc, gstRate: gst });
  }
  return {
    input: {
      type, issueDate, dueDate, number: number || undefined,
      contactId: str(body.contactId, 40) || null, companyId: str(body.companyId, 40) || null, leadId: str(body.leadId, 40) || null,
      customerName, customerGstin: gstin || null, customerAddress: str(body.customerAddress, 500) || null,
      customerPhone: str(body.customerPhone, 40) || null, customerEmail: str(body.customerEmail, 200) || null,
      placeOfSupply: pos || null,
      notes: body.notes === undefined ? undefined : str(body.notes, 2000) || null,
      terms: body.terms === undefined ? undefined : str(body.terms, 2000) || null,
      items,
      shipTo: opt(body.shipTo, 500), poNumber: opt(body.poNumber, 60),
      ...(body.branchId !== undefined ? { branchId: typeof body.branchId === "string" && body.branchId ? body.branchId.slice(0, 40) : null } : {}),
      reverseCharge: body.reverseCharge === undefined ? undefined : body.reverseCharge === true,
      irn: opt(body.irn, 64), ackNo: opt(body.ackNo, 30), ackDate: opt(body.ackDate, 30), einvoiceQr: opt(body.einvoiceQr, 4000),
    },
  };
}

const rupee = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
/** A line on the lead's activity for what someone did to its invoice / quote (who did what, when). */
export function logOnLead(inv: Pick<InvoiceFull, "leadId" | "type" | "number"> & { total?: number } | null | undefined, userId: string | null, what: string) {
  if (!inv?.leadId || !featureOn("activityDetail")) return;
  try { db.leadNote.add(inv.leadId, userId, `${docLabel(inv.type)} ${inv.number}: ${what}`, "system"); } catch { /* lead gone */ }
}
export const money = rupee;
