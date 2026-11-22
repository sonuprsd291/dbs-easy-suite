import { Suspense } from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { TeamChat } from "@/components/team-chat/team-chat";

export default function TeamChatPage() {
  return (
    <div className="app-shell bg-background">
      <Sidebar />
      <Suspense fallback={<main className="flex-1 p-6 text-sm text-muted-foreground">Loading Team Chat…</main>}>
        <TeamChat />
      </Suspense>
    </div>
  );
}
