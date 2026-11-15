/**
 * Keeps invoice customers in Contacts. A customer is a person (Contact) or a business (Company);
 * both carry the same billing details. Whatever is typed on an invoice is saved to the right one,
 * so next time picking them fills everything in.
 *
 * Person or business: a linked company or the "Business" choice means business; a GSTIN typed
 * without a link also means business; otherwise it's a person.
 */
import db from "@/lib/db";
import { type Billing } from "@/lib/billing";
import { stateFromGstin } from "@/lib/gst";
import type { InvoiceInput } from "@/lib/invoice-db";

export type CustomerKind = "person" | "business";

/** What the invoice says, turned into billing details for the saved customer (never wiping a tidy, structured address). */
function billingFromInvoice(input: InvoiceInput, cur: Billing & { name: string }): Billing {
  const out: Billing = {};
  const name = input.customerName.trim();
  if (name && name !== cur.name && !cur.billingName) out.billingName = name;
  if (input.customerGstin) {
    out.gstin = input.customerGstin.toUpperCase();
    if (!cur.billingState) out.billingState = stateFromGstin(out.gstin) || undefined;
    if (!cur.pan) out.pan = out.gstin.slice(2, 12);
  } else if (input.placeOfSupply && !cur.billingState) out.billingState = input.placeOfSupply;
  const structured = !!(cur.billingCity || cur.billingPincode);
  if (input.customerAddress && !structured) out.billingAddress = input.customerAddress.slice(0, 500);
  return out;
}

/** Link the document to a person or a business (existing or new) and store its billing details. */
export function syncCustomer(input: InvoiceInput & { customerKind?: CustomerKind }, userId: string | null): { contactId: string | null; companyId: string | null } {
  const name = input.customerName?.trim();
  if (!name) return { contactId: input.contactId ?? null, companyId: input.companyId ?? null };
  const kind: CustomerKind = input.customerKind ?? (input.companyId ? "business" : input.contactId ? "person" : input.customerGstin ? "business" : "person");

  if (kind === "business") {
    let co = input.companyId ? db.company.findById(input.companyId) : null;
    if (!co) co = db.company.create({ name, phone: input.customerPhone || null, email: input.customerEmail || null }).company;
    const patch: { phone?: string; email?: string } = {};
    if (!co.phone && input.customerPhone) patch.phone = input.customerPhone;
    if (!co.email && input.customerEmail) patch.email = input.customerEmail;
    if (Object.keys(patch).length) db.company.update(co.id, patch);
    db.company.setBilling(co.id, billingFromInvoice(input, co));
    // Keep a person linked if one was picked (the contact at that business)
    return { contactId: input.contactId && db.contact.findById(input.contactId) ? input.contactId : null, companyId: co.id };
  }

  let contactId = input.contactId && db.contact.findById(input.contactId) ? input.contactId : null;
  if (!contactId) {
    const match = db.contact.findMatch(input.customerPhone, input.customerEmail);
    if (match) contactId = match.id;
  }
  if (!contactId) {
    contactId = db.contact.create({
      name, phone: input.customerPhone || null, email: input.customerEmail || null,
      labels: [input.type === "invoice" ? "Customer" : "Prospect"], createdBy: userId,
    }).contact.id;
  } else {
    // Fill gaps on the contact; never overwrite a phone or email someone already saved
    const c = db.contact.findById(contactId)!;
    const patch: { phone?: string; email?: string } = {};
    if (!c.phone && input.customerPhone) patch.phone = input.customerPhone;
    if (!c.email && input.customerEmail) patch.email = input.customerEmail;
    if (Object.keys(patch).length) db.contact.update(contactId, patch);
  }
  db.contact.setBilling(contactId, billingFromInvoice(input, db.contact.findById(contactId)!));
  return { contactId, companyId: null };
}
