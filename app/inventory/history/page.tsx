import { Suspense } from "react";
import { Shell } from "@/components/inventory/shared";
import { StockHistory } from "@/components/inventory/history";

export default function Page() {
  return <Shell><Suspense><StockHistory /></Suspense></Shell>;
}
