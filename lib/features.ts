/**
 * Extras built into the suite. There are no on/off switches: each is always there, except one that belongs
 * to a pack or app (Branches → Repair Service pack, Manufacturing → DBS Easy Inventory), which shows only
 * once that is added.
 */
import { enabledModules } from "@/lib/licence";
import { FEATURES, type FeatureId } from "@/lib/features-shared";

export { FEATURES, type FeatureId } from "@/lib/features-shared";

export function featureOn(id: FeatureId): boolean {
  const f = FEATURES.find((x) => x.id === id) as { needs?: string } | undefined;
  return !f?.needs || (enabledModules() as string[]).includes(f.needs);
}

export function featureStates(): Record<FeatureId, boolean> {
  return Object.fromEntries(FEATURES.map((f) => [f.id, featureOn(f.id)])) as Record<FeatureId, boolean>;
}
