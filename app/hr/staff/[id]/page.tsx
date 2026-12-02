import { Suspense } from "react";
import { Shell } from "@/components/hr/shared";
import { HrPerson } from "@/components/hr/staff";

export const metadata = { title: "Staff" };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><Loaded params={params} /></Suspense>;
}
async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  return <Shell><HrPerson id={(await params).id} /></Shell>;
}
