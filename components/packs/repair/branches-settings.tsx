"use client";

import { usePublicConfig } from "@/components/auth/use-public-config";
import { FeatureSwitch } from "@/components/settings/features-card";
import { BranchesCard } from "@/components/settings/branches-card";

/** CRM settings → Repair Service pack → Branches: the switch, then the branches themselves while it's on. */
export function RepairBranchesSettings() {
  const { features } = usePublicConfig();
  return <><FeatureSwitch id="branches" />{features?.branches && <BranchesCard part="core" />}</>;
}
