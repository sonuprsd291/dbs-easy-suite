import { Suspense } from "react";
import { Shell } from "@/components/invoices/shared";
import { PersonPage } from "@/components/team/person-page";

export default function TeamMemberPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><Loaded params={params} /></Suspense>;
}

async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  return <Shell><PersonPage id={(await params).id} /></Shell>;
}
