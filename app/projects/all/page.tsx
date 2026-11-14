import { Suspense } from "react";
import { Shell } from "@/components/projects/shared";
import { ProjectsList } from "@/components/projects/projects-list";

export default function AllProjectsPage() {
  return <Suspense><Shell><ProjectsList /></Shell></Suspense>;
}
