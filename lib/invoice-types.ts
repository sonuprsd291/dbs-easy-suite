/**
 * DBS Easy Invoice: the kinds of document (safe to import in the browser).
 * - invoice: tax invoice (payments, GST records, books)
 * - quote: estimate; accepted or declined, then turned into an invoice
 * - proforma: proforma invoice, asks for an advance before the work; not a tax document
 * - receipt: GST receipt voucher for an advance received (Rule 50); later adjusted against the tax invoice
 */
export type DocType = "invoice" | "quote" | "proforma" | "receipt";
export const DOC_TYPES: DocType[] = ["invoice", "quote", "proforma", "receipt"];
export const isDocType = (v: unknown): v is DocType => typeof v === "string" && (DOC_TYPES as string[]).includes(v);
/** Not a tax document and takes no payments (quote, proforma). */
export const isEstimate = (t: string) => t === "quote" || t === "proforma";
/** Money is recorded against it (invoice, advance receipt). */
export const takesPayment = (t: string) => t === "invoice" || t === "receipt";
/** Numbered under the GST rule of at most 16 characters. */
export const gstNumbered = (t: string) => t === "invoice" || t === "receipt";
const LABEL: Record<DocType, string> = { invoice: "Invoice", quote: "Quote", proforma: "Proforma invoice", receipt: "Advance receipt" };
export const docLabel = (t: string) => LABEL[t as DocType] ?? "Invoice";
