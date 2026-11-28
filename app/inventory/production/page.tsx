import { Suspense } from "react";
import { Shell } from "@/components/inventory/shared";
import { ProductionPage } from "@/components/inventory/production";

export default function Page() {
  return <Shell><Suspense><ProductionPage /></Suspense></Shell>;
}
