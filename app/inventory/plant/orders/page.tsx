import { Suspense } from "react";
import { Shell } from "@/components/packs/bottling/shared";
import { OrdersPage } from "@/components/packs/bottling/orders";

export default function Page() {
  return <Shell><Suspense><OrdersPage /></Suspense></Shell>;
}
