import { Suspense } from "react";
import { Shell } from "@/components/inventory/shared";
import { ItemPage } from "@/components/inventory/item-page";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><Loaded params={params} /></Suspense>;
}

async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  return <Shell><ItemPage id={(await params).id} /></Shell>;
}
