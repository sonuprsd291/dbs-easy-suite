import { Shell } from "@/components/marketing/shared";
import { SegmentEditor } from "@/components/marketing/segments";

export const metadata = { title: "Segment" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <Shell><SegmentEditor app="whatsapp" id={(await params).id} /></Shell>; }
