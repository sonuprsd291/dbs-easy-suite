import { Suspense } from "react";
import { Shell } from "@/components/packs/bottling/shared";
import { PlantStock } from "@/components/packs/bottling/stock";

export default function Page() {
  return <Shell><Suspense><PlantStock /></Suspense></Shell>;
}
