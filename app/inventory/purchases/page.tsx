import { Suspense } from "react";
import { Shell } from "@/components/inventory/shared";
import { PurchasesPage } from "@/components/inventory/purchases";

export default function Page() {
  return <Shell><Suspense><PurchasesPage /></Suspense></Shell>;
}
