import { Suspense } from "react";
import { ReadGate, Shell } from "@/components/accounts/shared";
import { BankAccountPage } from "@/components/accounts/banking";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><Loaded params={params} /></Suspense>;
}

async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Shell><Suspense><ReadGate><BankAccountPage id={id} /></ReadGate></Suspense></Shell>;
}
