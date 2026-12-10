import { Shell } from "@/components/email/shared";
import { EmailCampaigns } from "@/components/email/campaigns";

export const metadata = { title: "Campaigns" };
export default function Page() { return <Shell><EmailCampaigns /></Shell>; }
