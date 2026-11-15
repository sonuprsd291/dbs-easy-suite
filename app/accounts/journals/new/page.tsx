import { Suspense } from "react";
import { ReadGate, Shell } from "@/components/accounts/shared";
import { JournalPage } from "@/components/accounts/journals";

export default function Page() {
  return <Shell><Suspense><ReadGate><JournalPage id={null} /></ReadGate></Suspense></Shell>;
}
