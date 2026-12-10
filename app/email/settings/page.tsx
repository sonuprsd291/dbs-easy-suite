import { Shell } from "@/components/email/shared";
import { EmailSettingsPage } from "@/components/email/settings";

export const metadata = { title: "Email settings" };
export default function Page() { return <Shell><EmailSettingsPage /></Shell>; }
