import { Suspense } from "react";
import { Shell } from "@/components/packs/bottling/shared";
import { DispatchPage } from "@/components/packs/bottling/inward-dispatch";

export default function Page() {
  return <Shell><Suspense><DispatchPage /></Suspense></Shell>;
}
