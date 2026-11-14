import { Suspense } from "react";
import { Shell } from "@/components/invoices/shared";
import { InvoicesView } from "@/components/invoices/invoices-view";

export default function InvoicesPage() {
  return <Shell><Suspense><InvoicesView /></Suspense></Shell>;
}
