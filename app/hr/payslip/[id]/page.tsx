import { Suspense } from "react";
import { Shell } from "@/components/hr/shared";
import { HrPayslip } from "@/components/hr/payroll";

export const metadata = { title: "Payslip" };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><Loaded params={params} /></Suspense>;
}
async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  return <Shell><HrPayslip id={(await params).id} /></Shell>;
}
