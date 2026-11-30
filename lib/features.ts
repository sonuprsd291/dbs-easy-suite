/**
 * Optional features: extras the base suite has but keeps out of the way until a business switches them on
 * (each switch sits on the settings page it belongs to, e.g. WhatsApp question flow on Core settings → WhatsApp). An industry pack can switch some on by default (e.g. the Repair pack
 * turns on Branches); the admin can still turn each one off.
 * Setting keys: features.<id> = "1" | "0". Unset = the pack default, or on when it's already in use.
 */
import db, { getDb } from "@/lib/db";
import { enabledModules } from "@/lib/licence";
import { FEATURES, PACK_FEATURES, type FeatureId } from "@/lib/features-shared";

export { FEATURES, type FeatureId } from "@/lib/features-shared";

/** Already in use from before the switch existed: keep it working */
function inUse(id: FeatureId): boolean {
  try {
    if (id === "branches") return !!(getDb().prepare("SELECT 1 FROM Branch LIMIT 1").get());
    if (id === "waFlow") { const v = JSON.parse(db.settings.get("wa.flow") || "{}"); return !!v?.on; }
    if (id === "oneOpenLead") return db.settings.get("leads.oneOpen") === "1";
  } catch { /* table not there yet */ }
  return false;
}

export function featureOn(id: FeatureId): boolean {
  const v = db.settings.get(`features.${id}`);
  if (v === "1") return true;
  if (v === "0") return false;
  const mods = enabledModules();
  if (Object.entries(PACK_FEATURES).some(([pack, ids]) => (mods as string[]).includes(pack) && ids.includes(id))) return true;
  return inUse(id);
}

export function featureStates(): Record<FeatureId, boolean> {
  return Object.fromEntries(FEATURES.map((f) => [f.id, featureOn(f.id)])) as Record<FeatureId, boolean>;
}
