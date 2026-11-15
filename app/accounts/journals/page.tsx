import { Suspense } from "react";
import { ReadGate, Shell } from "@/components/accounts/shared";
import { JournalsList } from "@/components/accounts/journals";

export default function Page() {
  return <Shell><Suspense><ReadGate><JournalsList /></ReadGate></Suspense></Shell>;
}
