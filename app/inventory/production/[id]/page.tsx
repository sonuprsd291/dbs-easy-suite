import { Suspense } from "react";
import { Shell } from "@/components/inventory/shared";
import { WOPage } from "@/components/inventory/production";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><Loaded params={params} /></Suspense>;
}

async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  return <Shell><WOPage id={(await params).id} /></Shell>;
}
