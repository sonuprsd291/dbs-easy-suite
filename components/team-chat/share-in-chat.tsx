"use client";

import { useChatLauncher } from "./floating-chat";
import Link from "next/link";
import { MessagesSquare } from "lucide-react";
import { chatHref, type ChatRecord } from "@/lib/team-chat-types";

export function ShareInChat({ kind, id }: ChatRecord) {
  const launch = useChatLauncher();
  const record = { kind, id };
  return (
    <Link href={chatHref("", record)} title="Share in Team Chat"
      onClick={event => {
        if (launch && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
          event.preventDefault();
          launch(record);
        }
      }}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted">
      <MessagesSquare aria-hidden className="size-4" />
      Share in chat
    </Link>
  );
}
