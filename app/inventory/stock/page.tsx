import { Suspense } from "react";
import { Shell } from "@/components/inventory/shared";
import { RecordStock } from "@/components/inventory/record-stock";

export default function Page() {
  return <Shell><Suspense><RecordStock /></Suspense></Shell>;
}
