import { Shell } from "@/components/email/shared";
import { EmailCampaign } from "@/components/email/campaigns";

export const metadata = { title: "Campaign" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <Shell><EmailCampaign id={(await params).id} /></Shell>; }
