import { Suspense } from "react";
import { Shell } from "@/components/packs/bottling/shared";
import { PlantSetup } from "@/components/packs/bottling/setup";

export default function Page() {
  return <Shell><Suspense><PlantSetup /></Suspense></Shell>;
}
