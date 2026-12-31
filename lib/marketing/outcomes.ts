/** Leads, won deals and paid invoices, read from the apps that are on, ready to be credited (see attribution.ts). */
import { getDb } from "@/lib/db";
import { enabledModules } from "@/lib/licence";
import { emailKey, phoneKey, toMs } from "./segments";
import type { Outcome } from "./attribution";

export const personKeys = (v: { email?: string | null; phone?: string | null; contactId?: string | null }) => {
  const e = emailKey(v.email), p = phoneKey(v.phone);
  return [e ? `e:${e}` : "", p ? `p:${p}` : "", v.contactId ? `c:${v.contactId}` : ""].filter(Boolean);
};

/** Everything since a moment (ms). Sales are money actually received, on invoices raised since then. */
export function loadOutcomes(since: number): Outcome[] {
  const d = getDb(), mods = enabledModules() as string[], out: Outcome[] = [];
  if (mods.includes("crm")) {
    for (const l of d.prepare("SELECT l.email, l.phone, l.contactId, l.createdAt, l.stageChangedAt, l.value, s.type FROM Lead l LEFT JOIN Stage s ON s.id = l.stageId WHERE l.isDemo = 0").all() as
      { email: string | null; phone: string | null; contactId: string | null; createdAt: string; stageChangedAt: string | null; value: number; type: string | null }[]) {
      const made = toMs(l.createdAt), won = l.type === "won" ? toMs(l.stageChangedAt) ?? made : null;
      if (made != null && made >= since) out.push({ kind: "lead", keys: personKeys(l), at: made, value: 0 });
      if (won != null && won >= since) out.push({ kind: "won", keys: personKeys(l), at: won, value: l.value || 0 });
    }
  }
  if (mods.includes("invoice") && d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'InvoicePayment'").get()) {
    // Recurring invoices raise themselves, so no message gets the credit for them
    for (const i of d.prepare(`SELECT i.customerEmail AS email, i.customerPhone AS phone, i.contactId, i.createdAt, SUM(p.amount + p.tds) AS paid
      FROM Invoice i JOIN InvoicePayment p ON p.invoiceId = i.id WHERE i.type = 'invoice' AND i.status <> 'cancelled' AND i.recurringId IS NULL GROUP BY i.id HAVING paid > 0`).all() as
      { email: string | null; phone: string | null; contactId: string | null; createdAt: string; paid: number }[]) {
      const at = toMs(i.createdAt);
      if (at != null && at >= since) out.push({ kind: "sale", keys: personKeys(i), at, value: i.paid / 100 });
    }
  }
  return out;
}
