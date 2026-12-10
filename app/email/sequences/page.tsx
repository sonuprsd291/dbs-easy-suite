import { Shell } from "@/components/email/shared";
import { EmailSequences } from "@/components/email/sequences";

export const metadata = { title: "Automated emails" };
export default function Page() { return <Shell><EmailSequences /></Shell>; }
