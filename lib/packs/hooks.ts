/**
 * Server-side questions the base asks every industry pack. Each pack answers only when it's switched on,
 * so the base stays the same whether a pack is installed or not.
 */
import db from "@/lib/db";
import { enabledModules } from "@/lib/licence";
import { repairDb } from "@/lib/packs/repair/db";
import { warrantyLabel } from "@/lib/packs/repair/shared";

/** Is there still work going on for this lead in a pack (e.g. a device being repaired)? Then the lead isn't really closed. */
export function leadHasOpenWork(leadId: string): boolean {
  try {
    if (enabledModules().includes("repair") && repairDb.openForLeads([leadId]).length) return true;
  } catch { /* pack tables not there yet */ }
  return false;
}

/** Easy mode: which roles see a pack's simple screens (only what they need). Default per pack; admins choose in the pack's settings. */
export const EASY_DEFAULTS: Record<string, string[]> = { repair: ["technician", "branch"] };
export const EASY_ROLES = ["technician", "branch", "sales", "manager"] as const;
export function easyRoles(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [pack, def] of Object.entries(EASY_DEFAULTS)) {
    let v = def;
    try { const raw = db.settings.get(`modules.easy.${pack}`); if (raw) v = (JSON.parse(raw) as string[]).filter((r) => (EASY_ROLES as readonly string[]).includes(r)); } catch { /* default */ }
    out[pack] = v;
  }
  return out;
}

/** Extra details an industry pack prints on an invoice (e.g. the devices repaired), between the parties and the items */
export type InvoiceExtras = { title: string; head: string[]; rows: string[][]; facts: [string, string][]; note?: string };

export function invoiceExtras(inv: { id: string; leadId: string | null; seller?: { branch?: string } }): InvoiceExtras | null {
  try {
    if (!inv.leadId || !enabledModules().includes("repair")) return null;
    const jobs = repairDb.list({ leadId: inv.leadId }).filter((j) => j.invoiceId === inv.id).reverse();
    if (!jobs.length) return null;
    const techs = [...new Set(jobs.map((j) => j.technicianId).filter((x): x is string => !!x))].map((id) => db.user.findById(id)?.name).filter(Boolean);
    const days = Math.max(...jobs.map((j) => j.warrantyDays || 0));
    return {
      title: "Device details",
      head: ["#", "Device", "Serial no.", "Complaint", "Repair done"],
      rows: jobs.map((j, i) => [String(i + 1), [j.deviceType, j.brand, j.model].filter(Boolean).join(" "), j.serial || "–", j.issue || "–", j.work || j.diagnosis || "–"]),
      facts: [
        ["Job ref", jobs.map((j) => j.code).join(", ")],
        ...(inv.seller?.branch ? [["Branch", inv.seller.branch]] as [string, string][] : []),
        ["Serviced by", techs.join(", ") || "–"],
        ["Warranty", days ? warrantyLabel(days) : "Not applicable"],
      ],
      note: "Please keep this invoice for warranty claims and future service. Quote the job or invoice number when you contact us.",
    };
  } catch { return null; }
}

/** An invoice was fully paid: packs move their work on (a repair to Payment received). */
export async function invoicePaid(invoiceId: string) {
  if (!enabledModules().includes("repair")) return;
  const { markPaid } = await import("@/lib/packs/repair/service");
  markPaid(invoiceId);
  await (await import("@/lib/packs/repair/docs")).queuePaidDoc(invoiceId);
}

/** Two leads were merged (fromId folded into intoId): pack records follow, whether or not the pack is on now. */
export function leadsMerged(fromId: string, intoId: string) {
  try { repairDb.moveLead(fromId, intoId); } catch (e) { console.warn("[packs] merge", e); }
}
