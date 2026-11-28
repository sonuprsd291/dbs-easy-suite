import { Suspense } from "react";
import { Shell } from "@/components/packs/bottling/shared";
import { PlantReports } from "@/components/packs/bottling/reports";

export default function Page() {
  return <Shell><Suspense><PlantReports /></Suspense></Shell>;
}
