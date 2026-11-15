import { Suspense } from "react";
import { ReadGate, Shell } from "@/components/accounts/shared";
import { ReportsPage } from "@/components/accounts/reports";

export default function Page() {
  return <Shell><Suspense><ReadGate><ReportsPage /></ReadGate></Suspense></Shell>;
}
