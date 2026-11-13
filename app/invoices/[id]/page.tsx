import { Suspense } from "react";
import { InvoiceEditor } from "@/components/invoices/invoice-editor";

export default function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><Loaded params={params} /></Suspense>;
}

async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InvoiceEditor id={id} />;
}
