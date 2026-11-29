import { Suspense } from "react";
import { PersonPage } from "@/components/contacts/person-page";

// The id comes from the URL at request time, so it's read inside a Suspense boundary
async function FromParams({ params }: { params: Promise<{ id: string }> }) {
  return <PersonPage id={(await params).id} />;
}
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><FromParams params={params} /></Suspense>;
}
