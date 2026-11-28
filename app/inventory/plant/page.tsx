import { Suspense } from "react";
import { Shell } from "@/components/packs/bottling/shared";
import { PlantDashboard } from "@/components/packs/bottling/dashboard";

export default function Page() {
  return <Shell><Suspense><PlantDashboard /></Suspense></Shell>;
}
