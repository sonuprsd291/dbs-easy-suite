import { Suspense } from "react";
import { LeadPage } from "@/components/leads/lead-page";
import { Sidebar } from "@/components/layout/sidebar";
import { LeadPageSkeleton } from "@/components/ui/skeletons";

// The id comes from the URL at request time, so it has to be read inside a Suspense boundary.
async function LeadFromParams({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LeadPage id={id} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="app-shell bg-background">
          <Suspense fallback={<aside className="hidden md:block w-56 shrink-0 border-r" />}><Sidebar /></Suspense>
          <main className="flex-1 min-w-0 overflow-y-auto"><LeadPageSkeleton /></main>
        </div>
      }
    >
      <LeadFromParams params={params} />
    </Suspense>
  );
}
