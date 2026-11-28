import { Suspense } from "react";
import { Shell } from "@/components/packs/bottling/shared";
import { InwardPage } from "@/components/packs/bottling/inward-dispatch";

export default function Page() {
  return <Shell><Suspense><InwardPage /></Suspense></Shell>;
}
