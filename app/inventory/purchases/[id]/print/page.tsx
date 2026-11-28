import { Suspense } from "react";

import { POPrint } from "@/components/inventory/purchases";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><Loaded params={params} /></Suspense>;
}

async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  return <POPrint id={(await params).id} />;
}
