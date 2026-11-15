import { Suspense } from "react";
import { ReadGate, Shell } from "@/components/accounts/shared";
import { VendorsList } from "@/components/accounts/vendors";

export default function Page() {
  return <Shell><Suspense><ReadGate><VendorsList /></ReadGate></Suspense></Shell>;
}
