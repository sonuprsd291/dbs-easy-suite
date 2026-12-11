import { Shell } from "@/components/email/shared";
import { EmailSequence } from "@/components/email/sequences";

export const metadata = { title: "Automated emails" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <Shell><EmailSequence id={(await params).id} /></Shell>; }
