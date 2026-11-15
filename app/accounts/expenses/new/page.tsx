import { Suspense } from "react";
import { Shell } from "@/components/accounts/shared";
import { BillEditor } from "@/components/accounts/bill-editor";

export default function Page() {
  return <Shell><Suspense><BillEditor id={null} /></Suspense></Shell>;
}
