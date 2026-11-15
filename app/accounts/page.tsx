import { Suspense } from "react";
import { Shell } from "@/components/accounts/shared";
import { AccountsDashboard } from "@/components/accounts/dashboard";

export default function Page() {
  return <Shell><Suspense><AccountsDashboard /></Suspense></Shell>;
}
