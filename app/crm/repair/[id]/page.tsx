import { RepairJobPage } from "@/components/packs/repair/job-page";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <RepairJobPage id={(await params).id} />;
}
