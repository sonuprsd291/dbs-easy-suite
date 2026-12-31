import { Shell } from "@/components/email/shared";
import { EmailSegment } from "@/components/email/segments";

export const metadata = { title: "Segment" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <Shell><EmailSegment id={(await params).id} /></Shell>; }
