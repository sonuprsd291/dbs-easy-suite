import { Suspense } from "react";
import { Shell } from "@/components/hr/shared";
import { HrPayRun } from "@/components/hr/payroll";

export const metadata = { title: "Payroll" };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><Loaded params={params} /></Suspense>;
}
async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  return <Shell><HrPayRun id={(await params).id} /></Shell>;
}
