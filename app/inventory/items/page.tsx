import { Suspense } from "react";
import { Shell } from "@/components/inventory/shared";
import { ItemsList } from "@/components/inventory/items";

export default function Page() {
  return <Shell><Suspense><ItemsList /></Suspense></Shell>;
}
