import { Suspense } from "react";
import { Shell } from "@/components/projects/shared";
import { Workload } from "@/components/projects/agency";

export default function TeamWorkloadPage() {
  return <Suspense><Shell><Workload /></Shell></Suspense>;
}
