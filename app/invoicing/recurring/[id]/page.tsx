import { Suspense } from "react";
import { Shell } from "@/components/invoices/shared";
import { RecurringEditor } from "@/components/invoices/recurring-page";

export default function RecurringItemPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><Loaded params={params} /></Suspense>;
}

async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Shell><Suspense><RecurringEditor id={id} /></Suspense></Shell>;
}
