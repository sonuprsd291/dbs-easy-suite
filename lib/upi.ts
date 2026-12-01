/** UPI payment link for what is still due on an invoice (client-safe). */
import type { InvoiceFull } from "@/lib/invoice-db";

/**
 * Some UPI apps refuse a payment link whose payee name or note has symbols (&, /, quotes...),
 * so both are kept to letters, digits, spaces, dots and hyphens.
 */
const plain = (s: string, max: number) => s.replace(/[^A-Za-z0-9 .-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function upiLink(inv: Pick<InvoiceFull, "seller" | "number" | "total" | "paid">): string | null {
  const due = Math.max(0, inv.total - inv.paid);
  if (!due) return null;
  const note = plain(`Invoice ${inv.number.replace(/\//g, "-")}`, 50);
  // The business's own (merchant) QR code: keep its payee details as the bank issued them, add this amount
  const fromQr = inv.seller.upiQrLink && /^upi:\/\/pay\?/i.test(inv.seller.upiQrLink) ? new URLSearchParams(inv.seller.upiQrLink.replace(/^upi:\/\/pay\?/i, "")) : null;
  if (fromQr?.get("pa")) {
    fromQr.set("am", (due / 100).toFixed(2)); fromQr.set("cu", "INR");
    if (!fromQr.get("tn")) fromQr.set("tn", note);
    return `upi://pay?${fromQr.toString().replace(/\+/g, "%20").replace(/%40/g, "@")}`;
  }
  const upi = inv.seller.upi?.trim();
  if (!upi || !/^[\w.-]+@[\w.-]+$/.test(upi)) return null;
  const q = new URLSearchParams({ pa: upi, pn: plain(inv.seller.name || "", 50) || "Payee", am: (due / 100).toFixed(2), cu: "INR", tn: note });
  // Spaces as %20 and the UPI ID's "@" left as it is: some UPI apps can't read "+" or "%40"
  return `upi://pay?${q.toString().replace(/\+/g, "%20").replace(/%40/g, "@")}`;
}

/** The same payment opened straight in one app. iPhones have no "any UPI app" chooser, so they need these. */
export const UPI_APPS = [
  { name: "Google Pay", scheme: "gpay://upi/pay" },
  { name: "PhonePe", scheme: "phonepe://pay" },
  { name: "Paytm", scheme: "paytmmp://pay" },
] as const;
export const upiAppLink = (link: string, scheme: string) => link.replace(/^upi:\/\/pay/, scheme);

/** The UPI ID a payment link pays (for "pay by hand"). */
export const upiPayee = (link: string) => new URLSearchParams(link.replace(/^upi:\/\/pay\?/i, "")).get("pa") ?? "";
