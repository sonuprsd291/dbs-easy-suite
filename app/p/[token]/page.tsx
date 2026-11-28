import { Suspense } from "react";
import { PlantPortal } from "@/components/packs/bottling/portal-view";

export const metadata = { title: "Your orders", robots: { index: false, follow: false } };

export default function PlantPortalPage({ params }: { params: Promise<{ token: string }> }) {
  return <Suspense><Inner params={params} /></Suspense>;
}
async function Inner({ params }: { params: Promise<{ token: string }> }) {
  return <PlantPortal token={(await params).token} />;
}
