import { Shell } from "@/components/invoices/shared";
import { Suspense } from "react";
import { InvoiceEditor } from "@/components/invoices/invoice-editor";

export default function NewInvoicePage() {
  return <Shell><Suspense><InvoiceEditor /></Suspense></Shell>;
}
