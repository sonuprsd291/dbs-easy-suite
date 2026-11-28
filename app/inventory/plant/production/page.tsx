import { Suspense } from "react";
import { Shell } from "@/components/packs/bottling/shared";
import { ProductionPage } from "@/components/packs/bottling/production";

export default function Page() {
  return <Shell><Suspense><ProductionPage /></Suspense></Shell>;
}
