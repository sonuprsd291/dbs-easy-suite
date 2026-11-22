import { NextRequest, NextResponse } from "next/server";
import { invoiceRole, parseInvoiceBody, requireInvoiceUser } from "@/lib/invoice-api";
import { syncCustomer } from "@/lib/invoice-customers";
import { FREQUENCIES, type Frequency, type RecurringInput } from "@/lib/invoice-recurring";
import type { PublicUser } from "@/lib/db";

/** Recurring invoices are tax invoices: Invoicing accountants and admins only. */
export function requireRecurringUser(req: NextRequest): { user: PublicUser } | { error: NextResponse } {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth;
  if (invoiceRole(auth.user) !== "accountant") return { error: NextResponse.json({ error: "Recurring invoices are for accountants and admins" }, { status: 403 }) };
  return auth;
}

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v));

export function cleanRecurring(b: Record<string, unknown>, user: PublicUser, partial = false): { error: string } | { value: Partial<RecurringInput> } {
  const v: Partial<RecurringInput> = {};
  if (!partial || b.template !== undefined) {
    const t = (b.template && typeof b.template === "object" ? b.template : {}) as Record<string, unknown>;
    const parsed = parseInvoiceBody({ ...t, type: "invoice" });
    if ("error" in parsed) return { error: parsed.error };
    const { type: _t, issueDate: _i, dueDate: _d, ...tpl } = parsed.input;
    void _t; void _i; void _d;
    // Save the customer to Contacts (person or business) so the schedule stays linked to them
    try { Object.assign(tpl, syncCustomer({ ...parsed.input, customerKind: t.customerKind === "business" || t.customerKind === "person" ? t.customerKind : undefined }, user)); } catch (e) {
      tpl.contactId = null;
      tpl.companyId = null;
      console.warn("[recurring-customer]", e);
    }
    v.template = tpl;
  }
  if (!partial || b.name !== undefined) {
    const name = typeof b.name === "string" ? b.name.trim().slice(0, 120) : "";
    if (!name && !v.template) return { error: "Give it a name" };
    v.name = name || `${v.template!.customerName} (recurring)`;
  }
  if (!partial || b.frequency !== undefined) {
    if (!FREQUENCIES.some((f) => f.id === b.frequency)) return { error: "Choose how often" };
    v.frequency = b.frequency as Frequency;
  }
  if (!partial || b.startDate !== undefined) { if (!isDate(b.startDate)) return { error: "Choose the first invoice date" }; v.startDate = b.startDate; }
  if (b.endDate !== undefined) { if (b.endDate && !isDate(b.endDate)) return { error: "End date isn't a date" }; v.endDate = (b.endDate as string) || null; }
  else if (!partial) v.endDate = null;
  if (b.maxCount !== undefined) {
    const n = b.maxCount === null || b.maxCount === "" ? null : Math.round(Number(b.maxCount));
    if (n !== null && (!Number.isFinite(n) || n < 1 || n > 1000)) return { error: "Number of invoices must be 1 to 1000" };
    v.maxCount = n;
  } else if (!partial) v.maxCount = null;
  if (b.dueDays !== undefined || !partial) {
    const n = Math.round(Number(b.dueDays ?? 7));
    if (!Number.isFinite(n) || n < 0 || n > 365) return { error: "Payment due days must be 0 to 365" };
    v.dueDays = n;
  }
  if (b.issueAs !== undefined || !partial) v.issueAs = b.issueAs === "draft" ? "draft" : "send";
  if (b.sendEmail !== undefined || !partial) v.sendEmail = b.sendEmail !== false;
  if (b.sendWhatsApp !== undefined || !partial) v.sendWhatsApp = b.sendWhatsApp === true;
  if (b.active !== undefined || !partial) v.active = b.active !== false;
  if (v.startDate && v.endDate && v.endDate < v.startDate) return { error: "The end date is before the first invoice" };
  return { value: v };
}
