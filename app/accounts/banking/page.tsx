import { Suspense } from "react";
import { ReadGate, Shell } from "@/components/accounts/shared";
import { BankingPage } from "@/components/accounts/banking";

export default function Page() {
  return <Shell><Suspense><ReadGate><BankingPage /></ReadGate></Suspense></Shell>;
}
