import { Suspense } from "react";
import { ReadGate, Shell } from "@/components/accounts/shared";
import { TaxPage } from "@/components/accounts/tax";

export default function Page() {
  return <Shell><Suspense><ReadGate><TaxPage /></ReadGate></Suspense></Shell>;
}
