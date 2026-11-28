import { JobSheet } from "@/components/packs/repair/job-sheet";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <JobSheet id={(await params).id} />;
}
