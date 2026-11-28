import { Suspense } from "react";
import { Shell } from "@/components/inventory/shared";
import { POEditor } from "@/components/inventory/purchases";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><Loaded params={params} /></Suspense>;
}

async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  return <Shell><POEditor id={(await params).id} /></Shell>;
}
