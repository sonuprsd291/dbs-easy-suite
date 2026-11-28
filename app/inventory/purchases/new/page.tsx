import { Suspense } from "react";
import { Shell } from "@/components/inventory/shared";
import { POEditor } from "@/components/inventory/purchases";

export default function Page() {
  return <Shell><Suspense><POEditor /></Suspense></Shell>;
}
