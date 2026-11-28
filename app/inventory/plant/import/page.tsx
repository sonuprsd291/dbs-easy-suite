import { Suspense } from "react";
import { Shell } from "@/components/packs/bottling/shared";
import { PlantImport } from "@/components/packs/bottling/import";

export default function Page() {
  return <Shell><Suspense><PlantImport /></Suspense></Shell>;
}
