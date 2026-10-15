import { Suspense } from "react";
import { LeadPage } from "@/components/leads/lead-page";

// The id comes from the URL at request time, so it has to be read inside a Suspense boundary.
async function LeadFromParams({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LeadPage id={id} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<div className="h-screen bg-background" />}>
      <LeadFromParams params={params} />
    </Suspense>
  );
}
