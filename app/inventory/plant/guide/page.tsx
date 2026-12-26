import { Suspense } from "react";
import { Shell } from "@/components/packs/bottling/shared";
import { PlantGuide } from "@/components/packs/bottling/guide";

export default function Page() {
  return <Shell><Suspense><PlantGuide /></Suspense></Shell>;
}
