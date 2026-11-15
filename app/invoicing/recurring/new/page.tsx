import { Suspense } from "react";
import { Shell } from "@/components/invoices/shared";
import { RecurringEditor } from "@/components/invoices/recurring-page";

export default function NewRecurringPage() {
  return <Shell><Suspense><RecurringEditor id={null} /></Suspense></Shell>;
}
