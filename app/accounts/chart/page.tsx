import { Suspense } from "react";
import { ReadGate, Shell } from "@/components/accounts/shared";
import { ChartPage } from "@/components/accounts/chart";

export default function Page() {
  return <Shell><Suspense><ReadGate><ChartPage /></ReadGate></Suspense></Shell>;
}
