import { Suspense } from "react";
import { Shell } from "@/components/hr/shared";
import { HrStaffForm } from "@/components/hr/staff";

export const metadata = { title: "Edit staff" };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><Loaded params={params} /></Suspense>;
}
async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  return <Shell><HrStaffForm id={(await params).id} /></Shell>;
}
