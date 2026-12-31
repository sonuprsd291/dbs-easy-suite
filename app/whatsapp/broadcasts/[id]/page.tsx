import { Shell } from "@/components/marketing/shared";
import { WaBroadcastPage } from "@/components/whatsapp/broadcast";

export const metadata = { title: "Broadcast" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <Shell><WaBroadcastPage id={(await params).id} /></Shell>; }
