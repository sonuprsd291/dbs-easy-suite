/**
 * Keeps invoice customers in Contacts: the GSTIN and billing address typed on an invoice are saved
 * to the contact, so next time picking the contact fills everything in.
 */
import db from "@/lib/db";
import type { InvoiceInput } from "@/lib/invoice-db";

/** Link the document to a contact (existing, matched by phone/email, or new) and store its billing details. Returns the contact id. */
export function syncCustomer(input: InvoiceInput, userId: string | null): string | null {
  const name = input.customerName?.trim();
  if (!name) return input.contactId ?? null;
  let contactId = input.contactId && db.contact.findById(input.contactId) ? input.contactId : null;
  if (!contactId) {
    const match = db.contact.findMatch(input.customerPhone, input.customerEmail);
    if (match) contactId = match.id;
  }
  if (!contactId) {
    const created = db.contact.create({
      name, phone: input.customerPhone || null, email: input.customerEmail || null,
      labels: [input.type === "invoice" ? "Customer" : "Prospect"], createdBy: userId,
    });
    contactId = created.contact.id;
  } else {
    // Fill gaps on the contact; never overwrite a phone or email someone already saved
    const c = db.contact.findById(contactId)!;
    const patch: { phone?: string; email?: string } = {};
    if (!c.phone && input.customerPhone) patch.phone = input.customerPhone;
    if (!c.email && input.customerEmail) patch.email = input.customerEmail;
    if (Object.keys(patch).length) db.contact.update(contactId, patch);
  }
  // The latest billing details win: that's what the business is invoicing now
  db.contact.setBilling(contactId, {
    gstin: input.customerGstin ? input.customerGstin : undefined,
    billingAddress: input.customerAddress ? input.customerAddress : undefined,
  });
  return contactId;
}
