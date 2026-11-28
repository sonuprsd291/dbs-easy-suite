/**
 * Server-side questions the base asks every industry pack. Each pack answers only when it's switched on,
 * so the base stays the same whether a pack is installed or not.
 */
import { enabledModules } from "@/lib/licence";
import { repairDb } from "@/lib/packs/repair/db";

/** Is there still work going on for this lead in a pack (e.g. a device being repaired)? Then the lead isn't really closed. */
export function leadHasOpenWork(leadId: string): boolean {
  try {
    if (enabledModules().includes("repair") && repairDb.openForLeads([leadId]).length) return true;
  } catch { /* pack tables not there yet */ }
  return false;
}
