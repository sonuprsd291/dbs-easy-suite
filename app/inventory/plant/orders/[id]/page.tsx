import { Suspense } from "react";
import { Shell } from "@/components/packs/bottling/shared";
import { OrderPage } from "@/components/packs/bottling/orders";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><Loaded params={params} /></Suspense>;
}

async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  return <Shell><OrderPage id={(await params).id} /></Shell>;
}
