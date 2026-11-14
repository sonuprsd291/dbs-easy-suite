import { Suspense } from "react";
import { Shell } from "@/components/projects/shared";
import { ProjectPage } from "@/components/projects/project-page";

export default function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><Loaded params={params} /></Suspense>;
}

async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  return <Shell><ProjectPage id={(await params).id} /></Shell>;
}
