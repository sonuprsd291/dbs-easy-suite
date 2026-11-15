/**
 * GST invoice checks (CGST Rule 46, Rule 48 and the 2025 rate changes), shared by the editor and the server.
 * `errors` stop an invoice from being issued; `warnings` are shown but don't block.
 */
import { GST_2_DATE, OLD_GST_RATES } from "@/lib/gst";

export type ComplianceSeller = { name: string; gstin: string; state: string; address: string; registered: boolean; bigTurnover?: boolean; einvoice?: boolean };
export type ComplianceDoc = {
  type: "invoice" | "quote"; number?: string | null; issueDate: string; customerName: string; customerGstin?: string | null; customerAddress?: string | null;
  placeOfSupply?: string | null; irn?: string | null; total: number; taxable: number;
  items: { description: string; hsn?: string | null; gstRate: number; qty: number; unit?: string | null }[];
};

/** Rule 46(e): an unregistered buyer's name, address and state must be printed from this value. */
export const B2C_DETAILS_LIMIT = 5_000_000; // ₹50,000 in paise
export const MAX_NUMBER_LENGTH = 16;

export function checkInvoice(d: ComplianceDoc, s: ComplianceSeller): { errors: string[]; warnings: string[] } {
  const errors: string[] = [], warnings: string[] = [];
  if (d.type !== "invoice") return { errors, warnings };
  const b2b = !!d.customerGstin;
  if (!s.name.trim()) errors.push("Add your business name in Invoicing settings.");
  if (s.registered) {
    if (!s.gstin) errors.push("Add your GSTIN in Invoicing settings, or untick “Charge GST” if you aren't registered.");
    if (!s.address.trim()) errors.push("Add your business address in Invoicing settings.");
  }
  if (d.number && d.number.length > MAX_NUMBER_LENGTH) errors.push(`Invoice number “${d.number}” is longer than 16 characters (Rule 46). Shorten the prefix in Invoicing settings.`);
  if (d.number && !/^[A-Za-z0-9/-]+$/.test(d.number)) errors.push("Invoice numbers may only use letters, numbers, “-” and “/”.");
  if (!d.customerName.trim()) errors.push("Add the customer's name.");

  // HSN / SAC: 6 digits above ₹5 crore turnover; 4 digits on B2B invoices up to ₹5 crore
  if (s.registered) {
    const need = s.bigTurnover ? 6 : b2b ? 4 : 0;
    d.items.forEach((it, i) => {
      const h = (it.hsn ?? "").trim();
      const label = `Item ${i + 1}${it.description ? ` (${it.description.slice(0, 30)})` : ""}`;
      if (h && !/^\d+$/.test(h)) errors.push(`${label}: HSN/SAC should be digits only.`);
      else if (need && h.length < need) errors.push(`${label}: needs a ${need}-digit HSN/SAC code${s.bigTurnover ? " (turnover above ₹5 crore)" : " on a B2B invoice"}.`);
      else if (!h) warnings.push(`${label}: no HSN/SAC code. Optional on B2C invoices under ₹5 crore turnover, but recommended.`);
      if (d.issueDate >= GST_2_DATE && OLD_GST_RATES.includes(it.gstRate)) warnings.push(`${label}: ${it.gstRate}% GST was removed on 22 Sep 2025 for almost all goods and services (now 5%, 18% or 40%). Check the rate.`);
    });
  }
  // Rule 46(e): unregistered buyer at ₹50,000 or more needs name, address and state
  if (!b2b && d.total >= B2C_DETAILS_LIMIT) {
    if (!(d.customerAddress ?? "").trim()) errors.push("For ₹50,000 or more to an unregistered buyer, add their address (Rule 46).");
    if (s.registered && !d.placeOfSupply) errors.push("For ₹50,000 or more to an unregistered buyer, choose their state as the place of supply (Rule 46).");
  }
  if (b2b && s.registered && !d.placeOfSupply) warnings.push("Choose the place of supply.");
  if (b2b && s.registered && s.einvoice && !(d.irn ?? "").trim()) errors.push("E-invoicing applies to you: generate the IRN for this B2B invoice on the e-invoice portal and add it under E-invoice (Rule 48). Without it the invoice isn't valid.");
  return { errors, warnings };
}
