import { Suspense } from "react";
import { Shell } from "@/components/invoices/shared";
import { ItemsPage } from "@/components/invoices/items-page";

export default function InvoicingItemsPage() {
  return <Shell><Suspense><ItemsPage /></Suspense></Shell>;
}
