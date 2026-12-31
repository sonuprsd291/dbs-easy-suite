import { Shell } from "@/components/marketing/shared";
import { WaSequencePage } from "@/components/whatsapp/sequence";

export const metadata = { title: "Automated messages" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <Shell><WaSequencePage id={(await params).id} /></Shell>; }
