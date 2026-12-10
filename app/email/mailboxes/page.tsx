import { Shell } from "@/components/email/shared";
import { EmailMailboxes } from "@/components/email/mailboxes";

export const metadata = { title: "Mailboxes" };
export default function Page() { return <Shell><EmailMailboxes /></Shell>; }
