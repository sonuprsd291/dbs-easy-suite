import { Suspense } from "react";
import { Shell } from "@/components/invoices/shared";
import { InvoicesView } from "@/components/invoices/invoices-view";

/** Quotes on their own page (a tab in the phone's bottom bar); Invoices still switches between both */
export default function QuotesPage() {
  return <Shell><Suspense><InvoicesView fixed="quote" /></Suspense></Shell>;
}
