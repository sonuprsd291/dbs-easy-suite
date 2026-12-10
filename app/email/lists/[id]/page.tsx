import { Shell } from "@/components/email/shared";
import { EmailListDetail } from "@/components/email/lists";

export const metadata = { title: "List" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <Shell><EmailListDetail id={(await params).id} /></Shell>; }
