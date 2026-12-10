import { Suspense } from "react";
import { Shell } from "@/components/email/shared";
import { EmailInbox } from "@/components/email/inbox";

export const metadata = { title: "Inbox" };
export default function Page() {
  return <Shell><Suspense><EmailInbox /></Suspense></Shell>;
}
