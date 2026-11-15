import { Suspense } from "react";
import { Shell } from "@/components/accounts/shared";
import { AccountsSettings } from "@/components/accounts/settings";

export default function Page() {
  return <Shell><Suspense><AccountsSettings /></Suspense></Shell>;
}
