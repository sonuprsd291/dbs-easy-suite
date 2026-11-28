import { Suspense } from "react";
import { Shell } from "@/components/inventory/shared";
import { SerialLookup } from "@/components/inventory/serials";

export default function Page() {
  return <Shell><Suspense><SerialLookup /></Suspense></Shell>;
}
