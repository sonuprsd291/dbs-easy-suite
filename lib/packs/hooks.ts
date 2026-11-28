/**
 * Server-side questions the base asks every industry pack. Each pack answers only when it's switched on,
 * so the base stays the same whether a pack is installed or not.
 */
import db from "@/lib/db";
import { enabledModules } from "@/lib/licence";
import { repairDb } from "@/lib/packs/repair/db";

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
