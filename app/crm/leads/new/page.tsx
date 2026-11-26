import { Suspense } from "react";
import { NewLeadPage } from "@/components/leads/new-lead-page";
import { Sidebar } from "@/components/layout/sidebar";

export default function Page() {
  return (
    <Suspense fallback={<div className="app-shell bg-background"><Suspense fallback={<aside className="hidden md:block w-56 shrink-0 border-r" />}><Sidebar /></Suspense><main className="flex-1" /></div>}>
      <NewLeadPage />
    </Suspense>
  );
}
