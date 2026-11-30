import { InboxView } from "@/components/inbox/inbox-view";

/** Instagram and Messenger chats, and comments on your posts (the "socialInbox" feature) */
export default function SocialInboxPage() {
  return (
    <div className="app-shell bg-background">
      <InboxView kind="social" />
    </div>
  );
}
