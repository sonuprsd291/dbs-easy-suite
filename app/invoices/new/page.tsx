import { Suspense } from "react";
import { InvoiceEditor } from "@/components/invoices/invoice-editor";

export default function NewInvoicePage() {
  return <Suspense><InvoiceEditor /></Suspense>;
}
