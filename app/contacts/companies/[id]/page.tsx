import { Suspense } from "react";
import { CompanyPage } from "@/components/contacts/company-page";

async function FromParams({ params }: { params: Promise<{ id: string }> }) {
  return <CompanyPage id={(await params).id} />;
}
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><FromParams params={params} /></Suspense>;
}
