import { Suspense } from "react";
import { Shell } from "@/components/projects/shared";
import { Retainers } from "@/components/projects/agency";

export default function RetainersPage() {
  return <Suspense><Shell><Retainers /></Shell></Suspense>;
}
