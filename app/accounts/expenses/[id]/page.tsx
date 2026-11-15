import { Suspense } from "react";
import { Shell } from "@/components/accounts/shared";
import { BillEditor } from "@/components/accounts/bill-editor";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><Loaded params={params} /></Suspense>;
}

async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Shell><Suspense><BillEditor id={id} /></Suspense></Shell>;
}
