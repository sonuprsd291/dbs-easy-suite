/** UPI payment link for what is still due on an invoice (client-safe). */
import type { InvoiceFull } from "@/lib/invoice-db";

export function upiLink(inv: Pick<InvoiceFull, "seller" | "number" | "total" | "paid">): string | null {
  const upi = inv.seller.upi?.trim();
  if (!upi || !/^[\w.\-_]+@[\w.\-]+$/.test(upi)) return null;
  const due = Math.max(0, inv.total - inv.paid);
  if (!due) return null;
  const q = new URLSearchParams({ pa: upi, pn: inv.seller.name || "Payee", am: (due / 100).toFixed(2), cu: "INR", tn: inv.number });
  return `upi://pay?${q.toString().replace(/\+/g, "%20")}`;
}
