import { Suspense } from "react";
import { PublicInvoice } from "@/components/invoices/public-invoice";

export const metadata = { title: "Invoice", robots: { index: false, follow: false } };

export default function PublicInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  return <Suspense><Inner params={params} /></Suspense>;
}
async function Inner({ params }: { params: Promise<{ token: string }> }) {
  return <PublicInvoice token={(await params).token} />;
}
