import { Suspense } from "react";
import { Shell } from "@/components/projects/shared";
import { ClientReports } from "@/components/projects/client-report";

export default function ClientReportsPage() {
  return <Suspense><Shell><ClientReports /></Shell></Suspense>;
}
